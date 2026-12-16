-- Nota: escrita pero NO aplicada. Aplicar a mano con `psql -1 -f` (no `db push`) y registrar en schema_migrations.
-- Aditiva: el código anterior sigue funcionando igual. La 070 (revoca el execute viejo) va DESPUÉS del deploy.
--
-- Freno de intentos de los códigos de 6 dígitos (fuerza bruta). Ventana de 15 minutos, solo fallos:
--   5 por cuenta, 10 por IP (HMAC, nunca cruda), 100 en total.
--
--   * reclamar_vinculo_con_freno: envuelve reclamar_vinculo_como_elder. Atrapa la excepción y devuelve el motivo
--     como dato, así la fila del fallo se confirma en la misma transacción. Bajo service_role auth.uid() es null:
--     la cuenta llega por parámetro (el servidor la toma de la sesión) y se fija en los claims solo durante la
--     llamada.
--   * reservar_intento_codigo / liberar_intento_codigo: para el ingreso sin sesión (/login), que busca el código
--     con el cliente admin. Se anota antes de buscar y se borra si el código existía.
--   * Un advisory lock serializa chequeo y anotación: pedidos en paralelo no pasan el tope.
--
-- Rollback (solo si la 070 no está aplicada):
--   drop function if exists public.reclamar_vinculo_con_freno(uuid, text, text),
--     public.reservar_intento_codigo(text), public.liberar_intento_codigo(bigint), public._codigo_bloqueado(uuid, text);
--   drop table if exists public.intentos_reclamo_codigo;

create table if not exists public.intentos_reclamo_codigo (
  id bigint generated always as identity primary key,
  usuario_id uuid,
  ip_hash text,
  creado_at timestamptz not null default now()
);

create index if not exists intentos_reclamo_codigo_fecha_idx on public.intentos_reclamo_codigo (creado_at);
create index if not exists intentos_reclamo_codigo_usuario_idx on public.intentos_reclamo_codigo (usuario_id, creado_at);
create index if not exists intentos_reclamo_codigo_ip_idx on public.intentos_reclamo_codigo (ip_hash, creado_at);

alter table public.intentos_reclamo_codigo enable row level security;
-- Sin policies: solo se toca desde las funciones de abajo.
revoke all on table public.intentos_reclamo_codigo from public, anon, authenticated;

create or replace function public._codigo_bloqueado(p_usuario uuid, p_ip_hash text)
returns boolean
language sql
volatile
security definer
set search_path = ''
as $$
  select
    (select count(*) from public.intentos_reclamo_codigo i
      where i.usuario_id = p_usuario and i.creado_at > now() - interval '15 minutes') >= 5
    or (select count(*) from public.intentos_reclamo_codigo i
      where i.ip_hash = p_ip_hash and i.creado_at > now() - interval '15 minutes') >= 10
    or (select count(*) from public.intentos_reclamo_codigo i
      where i.creado_at > now() - interval '15 minutes') >= 100;
$$;

revoke all on function public._codigo_bloqueado(uuid, text) from public, anon, authenticated;

create or replace function public.reclamar_vinculo_con_freno(p_usuario uuid, p_codigo text, p_ip_hash text)
returns table (vp_estado text, vp_cuidador_id uuid, vp_nombre text)
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_claims text := current_setting('request.jwt.claims', true);
  v_sub text := current_setting('request.jwt.claim.sub', true);
  v_cuidador uuid;
  v_nombre text;
  v_hay_fila boolean := false;
  v_error text;
begin
  if p_usuario is null or p_codigo is null then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('freno_codigo', 0));
  delete from public.intentos_reclamo_codigo i where i.creado_at < now() - interval '1 day';

  if public._codigo_bloqueado(p_usuario, p_ip_hash) then
    return query select 'demasiados_intentos'::text, null::uuid, null::text;
    return;
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', p_usuario, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_usuario::text, true);
  begin
    select f.cuidador_id, f.nombre into v_cuidador, v_nombre from public.reclamar_vinculo_como_elder(p_codigo) f;
    v_hay_fila := found;
  exception when others then
    v_error := sqlerrm;
  end;
  perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
  perform set_config('request.jwt.claim.sub', coalesce(v_sub, ''), true);

  if v_error is not null then
    insert into public.intentos_reclamo_codigo (usuario_id, ip_hash) values (p_usuario, p_ip_hash);
    return query select v_error, null::uuid, null::text;
    return;
  end if;
  if v_hay_fila then
    return query select 'ok'::text, v_cuidador, v_nombre;
  end if;
end;
$$;

revoke all on function public.reclamar_vinculo_con_freno(uuid, text, text) from public, anon, authenticated;
grant execute on function public.reclamar_vinculo_con_freno(uuid, text, text) to service_role;

-- null = bloqueado.
create or replace function public.reservar_intento_codigo(p_ip_hash text)
returns bigint
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id bigint;
begin
  perform pg_advisory_xact_lock(hashtextextended('freno_codigo', 0));
  delete from public.intentos_reclamo_codigo i where i.creado_at < now() - interval '1 day';
  if public._codigo_bloqueado(null, p_ip_hash) then
    return null;
  end if;
  insert into public.intentos_reclamo_codigo (ip_hash) values (p_ip_hash) returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.liberar_intento_codigo(p_id bigint)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  delete from public.intentos_reclamo_codigo i where i.id = p_id;
$$;

revoke all on function public.reservar_intento_codigo(text) from public, anon, authenticated;
revoke all on function public.liberar_intento_codigo(bigint) from public, anon, authenticated;
grant execute on function public.reservar_intento_codigo(text) to service_role;
grant execute on function public.liberar_intento_codigo(bigint) to service_role;

-- Cupos diarios de voz (hablar = caracteres, transcribir = bytes de audio), por persona y globales. Reusa
-- limites_pedidos (035): una fila por clave y día; el cron `dosis-vencidas` ya borra las viejas.
-- Todo o nada: devuelve 0 si sumó en todas las claves, o el índice del primer tope que se pasaría (sin sumar).
-- Rollback: drop function if exists public.consumir_cupos(text[], timestamptz, int, int[]);
create or replace function public.consumir_cupos(p_claves text[], p_ventana_inicio timestamptz, p_cantidad int, p_maximos int[])
returns int
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_cuenta int;
begin
  if p_claves is null or p_maximos is null or p_ventana_inicio is null or p_cantidad is null or p_cantidad <= 0
     or cardinality(p_claves) <> cardinality(p_maximos) then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('consumir_cupos', 0));

  for i in 1..cardinality(p_claves) loop
    v_cuenta := coalesce(
      (select l.cuenta from public.limites_pedidos l where l.clave = p_claves[i] and l.ventana_inicio = p_ventana_inicio), 0);
    if v_cuenta::bigint + p_cantidad > p_maximos[i] then
      return i;
    end if;
  end loop;

  insert into public.limites_pedidos as l (clave, ventana_inicio, cuenta)
  select c, p_ventana_inicio, p_cantidad from unnest(p_claves) c
  on conflict (clave, ventana_inicio) do update set cuenta = l.cuenta + p_cantidad;
  return 0;
end;
$$;

revoke all on function public.consumir_cupos(text[], timestamptz, int, int[]) from public, anon, authenticated;
grant execute on function public.consumir_cupos(text[], timestamptz, int, int[]) to service_role;
