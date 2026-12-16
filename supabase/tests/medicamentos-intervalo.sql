-- Test de la migración 066: `medicamento_toca_en` tiene que dar lo mismo que
-- `tocaEnFecha` (apps/web/src/lib/medicamentos/frecuencia.test.ts): mismos casos.
-- Correr DESPUÉS de aplicar 066:  psql "$DB" -f supabase/tests/medicamentos-intervalo.sql
-- Sin filas de datos: solo llama a la función. Falla con un error si algún caso no coincide.

do $$
declare
  casos record;
  fallas int := 0;
begin
  for casos in
    select * from (values
      -- descripción,                       dias,                         fin,          inicio,        cant, unidad,    fecha,        esperado
      ('todos los días',                   '{}'::text[],                 null::date,   null::date,    null::int, null::text, '2026-12-05'::date, true),
      ('sábado elegido',                   '{lunes,sabado}',             null,         null,          null, null,       '2026-12-05', true),
      ('sábado no elegido',                '{lunes}',                    null,         null,          null, null,       '2026-12-05', false),
      ('fin inclusive',                    '{}',                         '2026-12-05', null,          null, null,       '2026-12-05', true),
      ('después del fin',                  '{}',                         '2026-12-04', null,          null, null,       '2026-12-05', false),
      ('cada 2 meses: inicio',             '{}',                         null,         '2026-03-15',  2,    'meses',    '2026-03-15', true),
      ('cada 2 meses: mes del medio',      '{}',                         null,         '2026-03-15',  2,    'meses',    '2026-04-15', false),
      ('cada 2 meses: +2',                 '{}',                         null,         '2026-03-15',  2,    'meses',    '2026-05-15', true),
      ('cada 2 meses: día siguiente',      '{}',                         null,         '2026-03-15',  2,    'meses',    '2026-05-16', false),
      ('cada 2 meses: cruza el año',       '{}',                         null,         '2026-03-15',  2,    'meses',    '2027-01-15', true),
      ('antes del inicio',                 '{}',                         null,         '2026-03-15',  1,    'meses',    '2026-02-15', false),
      ('31 -> 28 de febrero',              '{}',                         null,         '2026-01-31',  1,    'meses',    '2026-02-28', true),
      ('31 -> 30 de abril',                '{}',                         null,         '2026-01-31',  1,    'meses',    '2026-04-30', true),
      ('31 -> no el 29 de abril',          '{}',                         null,         '2026-01-31',  1,    'meses',    '2026-04-29', false),
      ('31 de mayo',                       '{}',                         null,         '2026-01-31',  1,    'meses',    '2026-05-31', true),
      ('29/2 en año no bisiesto',          '{}',                         null,         '2028-02-29',  12,   'meses',    '2029-02-28', true),
      ('29/2 en año bisiesto',             '{}',                         null,         '2028-02-29',  12,   'meses',    '2032-02-29', true),
      ('28/2 en año bisiesto no',          '{}',                         null,         '2028-02-29',  12,   'meses',    '2032-02-28', false),
      ('cada 3 días sí',                   '{}',                         null,         '2026-12-01',  3,    'dias',     '2026-12-07', true),
      ('cada 3 días no',                   '{}',                         null,         '2026-12-01',  3,    'dias',     '2026-12-08', false),
      ('cada 2 semanas sí',                '{}',                         null,         '2026-12-01',  2,    'semanas',  '2026-12-15', true),
      ('cada 2 semanas no',                '{}',                         null,         '2026-12-01',  2,    'semanas',  '2026-12-08', false),
      ('cada 10 días cruza el año',        '{}',                         null,         '2026-12-25',  10,   'dias',     '2027-01-04', true),
      ('con intervalo no cuentan los días','{lunes}',                    null,         '2026-03-15',  1,    'meses',    '2026-04-15', true),
      ('el fin corta el intervalo',        '{}',                         '2026-04-01', '2026-03-15',  1,    'meses',    '2026-04-15', false)
    ) as t(descripcion, dias, fin, inicio, cant, unidad, fecha, esperado)
  loop
    if medicamento_toca_en(casos.dias, casos.fin, casos.inicio, casos.cant, casos.unidad, casos.fecha) is distinct from casos.esperado then
      raise warning 'FALLA: %', casos.descripcion;
      fallas := fallas + 1;
    end if;
  end loop;
  if fallas > 0 then
    raise exception '% caso(s) de medicamento_toca_en no coinciden con tocaEnFecha', fallas;
  end if;
  raise notice 'medicamento_toca_en: todos los casos PASS';
end $$;

-- El check de "intervalo completo": las dos columnas juntas y con fecha de inicio.
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'medicamentos_intervalo_completo'
  ) then
    raise exception 'falta el check medicamentos_intervalo_completo';
  end if;
  raise notice 'check medicamentos_intervalo_completo: PASS';
end $$;
