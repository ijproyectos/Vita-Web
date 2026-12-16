-- Nota: escrita pero NO aplicada. Requiere 044. Aplicar con `psql -1 -f` y registrar en schema_migrations.
-- vita+ pasa a un precio fijo en pesos, solo mensual (decisión del usuario, 2026-12-16): $ 8.990 por mes. Se van el
-- plan anual y la conversión del dólar.
--
--   * usd_centavos y fx_ars dejan de ser obligatorios: las suscripciones nuevas los dejan en null. Las filas anteriores
--     los conservan y los CHECK (> 0) siguen valiendo para quien los tenga.
--   * iniciar_suscripcion_vita_plus_pesos: misma guarda que la función de 044, plan mensual y solo el monto en pesos,
--     que lo fija el servidor. La función de 044 no se toca (el código anterior sigue andando).
-- Cobros, renovaciones, baja y arrepentimiento no cambian: comparan contra el `ars_pesos` guardado de cada
-- suscripción. Sin esta migración falla SOLO crear una suscripción nueva (no existe la función; no se cobra nada).
-- Rollback (solo si no hay filas con usd_centavos/fx_ars en null):
--   drop function if exists public.iniciar_suscripcion_vita_plus_pesos(uuid, text, int);
--   alter table public.vita_plus_suscripciones alter column usd_centavos set not null, alter column fx_ars set not null;

alter table public.vita_plus_suscripciones
  alter column usd_centavos drop not null,
  alter column fx_ars drop not null;

create or replace function public.iniciar_suscripcion_vita_plus_pesos(
  p_usuario uuid,
  p_referencia text,
  p_ars int
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_usuario is null or p_referencia is null or p_ars is null then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('vita_plus:' || p_usuario::text, 0));

  if exists (
    select 1 from public.vita_plus_suscripciones s
    where s.usuario_id = p_usuario and s.estado in ('authorized', 'paused')
  ) then
    raise exception 'already_subscribed' using errcode = '54000';
  end if;

  if exists (
    select 1 from public.vita_plus_suscripciones s
    where s.usuario_id = p_usuario and s.estado = 'pending' and s.creada_at > now() - interval '60 seconds'
  ) then
    raise exception 'create_throttled' using errcode = '54000';
  end if;

  insert into public.vita_plus_suscripciones (usuario_id, external_reference, plan, meses, ars_pesos)
  values (p_usuario, p_referencia, 'mensual', 1, p_ars)
  returning id into v_id;

  return v_id;
end;
$$;

revoke execute on function public.iniciar_suscripcion_vita_plus_pesos(uuid, text, int) from public, anon, authenticated;
grant execute on function public.iniciar_suscripcion_vita_plus_pesos(uuid, text, int) to service_role;
