-- Freno de intentos de códigos de vínculo — tests para las migraciones 069 y 070.
--
-- Script psql a mano: cada sección es una transacción con ROLLBACK. Un run limpio imprime un `NOTICE: PASS: ...`
-- por aserción. Requisitos: 069 aplicada y dos cuentas reales sin vínculo entre sí (cuidador_id, elder_id).
--
-- Run:
--   psql "<pooler connection string>" -v cuidador_id="'<uuid>'" -v elder_id="'<uuid>'" \
--     -f supabase/tests/freno-codigo-vinculo.sql

\set ON_ERROR_STOP on

-- 1 — Solo service_role: authenticated no ve la tabla ni ejecuta las funciones nuevas
begin;
  select set_config('request.jwt.claims', json_build_object('sub', :elder_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  do $$
  begin
    begin
      perform * from reclamar_vinculo_con_freno(gen_random_uuid(), '000000', 'ip');
      raise exception 'FAIL: 1 authenticated ejecutó reclamar_vinculo_con_freno';
    exception when insufficient_privilege then raise notice 'PASS: 1a reclamar_vinculo_con_freno vedada';
    end;
    begin
      perform reservar_intento_codigo('ip');
      raise exception 'FAIL: 1 authenticated ejecutó reservar_intento_codigo';
    exception when insufficient_privilege then raise notice 'PASS: 1b reservar_intento_codigo vedada';
    end;
    begin
      perform count(*) from intentos_reclamo_codigo;
      raise exception 'FAIL: 1 authenticated lee intentos_reclamo_codigo';
    exception when insufficient_privilege then raise notice 'PASS: 1c tabla vedada';
    end;
  end $$;
rollback;

-- 2 — Los fallos quedan anotados aunque la RPC interna lance, y al 6.º ni un código válido pasa
begin;
  delete from intentos_reclamo_codigo;
  insert into vinculos_cuidador (cuidador_id, elder_id, email_invitado, codigo, expira_at)
  values (:cuidador_id, null, '', '987653', now() + interval '30 minutes');
  select set_config('app.elder', (:elder_id)::text, true);
  do $$
  declare v_elder uuid := current_setting('app.elder')::uuid; r record; n int;
  begin
    for i in 1..5 loop
      select * into r from reclamar_vinculo_con_freno(v_elder, '000000', 'ip-a');
      if r.vp_estado <> 'codigo_no_encontrado' then raise exception 'FAIL: 2 estado %', r.vp_estado; end if;
    end loop;
    select count(*) into n from intentos_reclamo_codigo where usuario_id = v_elder;
    if n <> 5 then raise exception 'FAIL: 2 fallos anotados %', n; end if;
    select * into r from reclamar_vinculo_con_freno(v_elder, '987653', 'ip-b');
    if r.vp_estado <> 'demasiados_intentos' then raise exception 'FAIL: 2 no bloqueó la cuenta (%)', r.vp_estado; end if;
    raise notice 'PASS: 2 fallos durables y tope por cuenta';
  end $$;
rollback;

-- 3 — Un código válido vincula a la cuenta del parámetro, no anota nada y restaura los claims
begin;
  delete from intentos_reclamo_codigo;
  insert into vinculos_cuidador (id, cuidador_id, elder_id, email_invitado, codigo, expira_at)
  values ('cccccccc-0000-0000-0000-000000000001', :cuidador_id, null, '', '987654', now() + interval '30 minutes');
  select set_config('app.elder', (:elder_id)::text, true);
  select set_config('request.jwt.claims', '{"role":"service_role"}', true);
  set local role service_role;
  do $$
  declare v_elder uuid := current_setting('app.elder')::uuid; r record;
  begin
    select * into r from reclamar_vinculo_con_freno(v_elder, '987654', 'ip-a');
    if r.vp_estado is distinct from 'ok' then raise exception 'FAIL: 3 estado %', r.vp_estado; end if;
    if auth.uid() is not null then raise exception 'FAIL: 3 quedaron claims de la persona'; end if;
  end $$;
  reset role;
  do $$
  declare n int;
  begin
    select count(*) into n from vinculos_cuidador
    where id = 'cccccccc-0000-0000-0000-000000000001' and estado = 'aceptado'
      and elder_id = current_setting('app.elder')::uuid;
    if n <> 1 then raise exception 'FAIL: 3 no vinculó'; end if;
    select count(*) into n from intentos_reclamo_codigo;
    if n <> 0 then raise exception 'FAIL: 3 un éxito anotó fallo'; end if;
    raise notice 'PASS: 3 vincula bajo service_role';
  end $$;
rollback;

-- 4 — Topes por IP (cuentas distintas) y global
begin;
  delete from intentos_reclamo_codigo;
  do $$
  declare r record;
  begin
    for i in 1..10 loop
      perform * from reclamar_vinculo_con_freno(gen_random_uuid(), '000000', 'ip-a');
    end loop;
    select * into r from reclamar_vinculo_con_freno(gen_random_uuid(), '000000', 'ip-a');
    if r.vp_estado <> 'demasiados_intentos' then raise exception 'FAIL: 4 tope por IP (%)', r.vp_estado; end if;
    raise notice 'PASS: 4a tope por IP';

    insert into intentos_reclamo_codigo (ip_hash) select 'ip-' || g from generate_series(1, 90) g;
    select * into r from reclamar_vinculo_con_freno(gen_random_uuid(), '000000', 'ip-nueva');
    if r.vp_estado <> 'demasiados_intentos' then raise exception 'FAIL: 4 tope global (%)', r.vp_estado; end if;
    if reservar_intento_codigo('ip-otra') is not null then raise exception 'FAIL: 4 tope global sin sesión'; end if;
    raise notice 'PASS: 4b tope global';
  end $$;
rollback;

-- 5 — Reservar y liberar (ingreso sin sesión)
begin;
  delete from intentos_reclamo_codigo;
  do $$
  declare v bigint; n int;
  begin
    v := reservar_intento_codigo('ip-a');
    perform liberar_intento_codigo(v);
    select count(*) into n from intentos_reclamo_codigo;
    if n <> 0 then raise exception 'FAIL: 5 liberar no borró'; end if;
    for i in 1..10 loop perform reservar_intento_codigo('ip-a'); end loop;
    if reservar_intento_codigo('ip-a') is not null then raise exception 'FAIL: 5 no bloqueó la IP'; end if;
    raise notice 'PASS: 5 reservar/liberar';
  end $$;
rollback;

-- 6 — Con la 070: authenticated ya no llama a la RPC directa (sin la 070 avisa SKIP)
begin;
  select set_config('request.jwt.claims', json_build_object('sub', :elder_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
  do $$
  begin
    if has_function_privilege('authenticated', 'public.reclamar_vinculo_como_elder(text)', 'execute') then
      raise notice 'SKIP: 6 la 070 no está aplicada';
    else
      begin
        perform * from reclamar_vinculo_como_elder('000000');
        raise exception 'FAIL: 6 authenticated ejecutó la RPC directa';
      exception when insufficient_privilege then raise notice 'PASS: 6 RPC directa revocada';
      end;
    end if;
  end $$;
rollback;
