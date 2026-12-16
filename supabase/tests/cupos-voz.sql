-- Cupos diarios de voz — tests para consumir_cupos (migración 069; requiere la 035).
--
-- Script psql a mano, cada sección con ROLLBACK. Run:
--   psql "<pooler connection string>" -v user_a="'<uuid>'" -f supabase/tests/cupos-voz.sql

\set ON_ERROR_STOP on

-- 1 — Suma en todas las claves; si una se pasaría, no suma en ninguna
begin;
  do $$
  declare r int; a int; g int;
  begin
    r := consumir_cupos(array['test:u', 'test:g'], '2026-01-01 03:00+00', 60, array[100, 150]);
    if r <> 0 then raise exception 'FAIL: 1 primer consumo %', r; end if;
    r := consumir_cupos(array['test:u', 'test:g'], '2026-01-01 03:00+00', 60, array[100, 150]);
    if r <> 1 then raise exception 'FAIL: 1 tope de la persona %', r; end if;
    r := consumir_cupos(array['test:u2', 'test:g'], '2026-01-01 03:00+00', 100, array[100, 150]);
    if r <> 2 then raise exception 'FAIL: 1 tope global %', r; end if;
    select cuenta into a from limites_pedidos where clave = 'test:u';
    select cuenta into g from limites_pedidos where clave = 'test:g';
    if a <> 60 or g <> 60 then raise exception 'FAIL: 1 un rechazo sumó (% %)', a, g; end if;
    raise notice 'PASS: 1 todo o nada';
  end $$;
rollback;

-- 2 — authenticated no la ejecuta
begin;
  select set_config('request.jwt.claims', json_build_object('sub', :user_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  do $$
  begin
    perform consumir_cupos(array['x'], now(), 1, array[1]);
    raise exception 'FAIL: 2 authenticated ejecutó consumir_cupos';
  exception when insufficient_privilege then raise notice 'PASS: 2 solo service_role';
  end $$;
rollback;
