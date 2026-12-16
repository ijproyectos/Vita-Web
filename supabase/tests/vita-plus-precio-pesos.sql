-- vita+ precio fijo en pesos — test de la migración 068 (requiere 044 y 068 y una cuenta real). Todo con ROLLBACK.
--
-- Run:
--   psql "<pooler connection string>" -v user_a="'<uuid>'" -f supabase/tests/vita-plus-precio-pesos.sql

\set ON_ERROR_STOP on

begin;
  select set_config('app.a', (:user_a)::text, true);
  delete from public.vita_plus_suscripciones where usuario_id = :user_a;
  do $$
  declare
    v_id uuid;
    v_fila public.vita_plus_suscripciones%rowtype;
  begin
    v_id := public.iniciar_suscripcion_vita_plus_pesos(current_setting('app.a')::uuid, 'ref-pesos-000000000001', 8990);
    select * into v_fila from public.vita_plus_suscripciones s where s.id = v_id;
    if v_fila.plan <> 'mensual' or v_fila.meses <> 1 or v_fila.ars_pesos <> 8990
       or v_fila.usd_centavos is not null or v_fila.fx_ars is not null then
      raise exception 'FAIL: fila inesperada %', row_to_json(v_fila);
    end if;
    raise notice 'PASS: suscripción mensual en pesos, sin dólares';

    begin
      perform public.iniciar_suscripcion_vita_plus_pesos(current_setting('app.a')::uuid, 'ref-pesos-000000000002', 8990);
      raise exception 'FAIL: permitió dos creaciones seguidas';
    exception when sqlstate '54000' then
      raise notice 'PASS: segunda creación seguida = create_throttled';
    end;
  end $$;
rollback;
