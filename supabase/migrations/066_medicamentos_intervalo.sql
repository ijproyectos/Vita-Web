-- 066: medicamentos "cada cierto tiempo" (ej. vitamina D cada 2 meses).
--
-- Decisión del usuario (2026-12-05, opción A): una regla fija "cada N
-- días/semanas/meses desde `fecha_inicio`" (columna de 023). Si el día de
-- `fecha_inicio` no existe en un mes (31 en abril), toca el último día de ese
-- mes. Con intervalo, `dias_recurrentes` no se usa. `fecha_fin` corta igual.
-- null en las dos columnas = por días de la semana, como siempre.
--
-- La regla vive en la app en lib/medicamentos/frecuencia.ts (`tocaEnFecha`) y
-- acá en `medicamento_toca_en`: si cambia una, cambiar la otra.
--
-- `resumen_profesional` es la definición de 058 con dos cambios: la
-- adherencia usa `medicamento_toca_en` y cada medicamento suma
-- intervalo_cantidad / intervalo_unidad / fecha_inicio.
--
-- Requiere 052, 053, 056 y 058 aplicadas antes. Sin esta migración la app
-- sigue por días de la semana (las columnas faltan y se ignoran).
-- Aplicar con `psql -1` y registrar en supabase_migrations.schema_migrations.

alter table medicamentos
  add column if not exists intervalo_cantidad int
    check (intervalo_cantidad is null or intervalo_cantidad between 1 and 365),
  add column if not exists intervalo_unidad text
    check (intervalo_unidad is null or intervalo_unidad in ('dias', 'semanas', 'meses'));

-- Las dos van juntas y, con intervalo, hace falta el "desde".
alter table medicamentos
  add constraint medicamentos_intervalo_completo check (
    (intervalo_cantidad is null and intervalo_unidad is null)
    or (intervalo_cantidad is not null and intervalo_unidad is not null and fecha_inicio is not null)
  );

-- ¿Toca el medicamento la fecha `p_d` (fecha de Argentina)? Misma regla que tocaEnFecha.
create or replace function medicamento_toca_en(
  p_dias text[],
  p_fin date,
  p_inicio date,
  p_cantidad int,
  p_unidad text,
  p_d date
)
returns boolean
language sql
immutable
set search_path = public, pg_temp
as $$
  select case
    when p_fin is not null and p_d > p_fin then false
    when p_cantidad is not null and p_cantidad >= 1
         and p_unidad in ('dias', 'semanas', 'meses') and p_inicio is not null then
      case
        when p_d < p_inicio then false
        when p_unidad = 'dias' then (p_d - p_inicio) % p_cantidad = 0
        when p_unidad = 'semanas' then (p_d - p_inicio) % (7 * p_cantidad) = 0
        else
          ((extract(year from p_d)::int - extract(year from p_inicio)::int) * 12
            + extract(month from p_d)::int - extract(month from p_inicio)::int) % p_cantidad = 0
          and extract(day from p_d)::int = least(
            extract(day from p_inicio)::int,
            extract(day from (date_trunc('month', p_d) + interval '1 month - 1 day'))::int
          )
      end
    else coalesce(cardinality(p_dias), 0) = 0
      or (array['lunes','martes','miercoles','jueves','viernes','sabado','domingo'])[extract(isodow from p_d)::int]
         = any (p_dias)
  end
$$;

revoke execute on function medicamento_toca_en(text[], date, date, int, text, date) from public;
grant execute on function medicamento_toca_en(text[], date, date, int, text, date) to anon, authenticated, service_role;

create or replace function resumen_profesional(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_hash text;
  v_uid uuid;
  v_expira timestamptz;
  v_hoy_ar date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  v_perfil perfiles%rowtype;
  v_edad int;
  v_paciente jsonb;
  v_medicamentos jsonb;
  v_adherencia jsonb;
  v_estudios jsonb;
  v_mediciones jsonb;
begin
  if p_token is null or length(p_token) = 0 or length(p_token) > 200 then
    return null;
  end if;

  v_hash := encode(sha256(convert_to(p_token, 'UTF8')), 'hex');

  update enlaces_profesional e
  set accesos = e.accesos + 1,
      ultimo_acceso_at = now()
  where e.token_hash = v_hash
    and e.revocado_at is null
    and e.expira_at > now()
  returning e.usuario_id, e.expira_at into v_uid, v_expira;

  if not found then
    return null;
  end if;

  select * into v_perfil from perfiles p where p.id = v_uid;

  if v_perfil.fecha_nacimiento is not null then
    v_edad := date_part('year', age(v_hoy_ar, v_perfil.fecha_nacimiento))::int;
  end if;

  v_paciente := jsonb_build_object(
    'nombre', nullif(split_part(btrim(coalesce(v_perfil.nombre, '')), ' ', 1), ''),
    'edad', v_edad,
    'edad_rango', case when v_edad is null then v_perfil.edad_rango else null end,
    'genero', v_perfil.genero,
    'grupo_sanguineo', v_perfil.grupo_sanguineo,
    'altura_cm', v_perfil.altura_cm,
    'peso_kg', v_perfil.peso_kg,
    'obra_social', v_perfil.obra_social
  );

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'nombre', m.nombre,
      -- 056: droga aparte del nombre (null si no se cargó).
      'droga', m.droga,
      'dosis', m.dosis,
      'unidad', m.unidad,
      'hora', m.hora_programada,
      'momento', m.momento_dia,
      'dias', to_jsonb(m.dias_recurrentes),
      -- 066: "cada cierto tiempo" (null = por días de la semana).
      'intervalo_cantidad', m.intervalo_cantidad,
      'intervalo_unidad', m.intervalo_unidad,
      'fecha_inicio', m.fecha_inicio,
      'con_comida', m.con_comida,
      'frecuencia', m.frecuencia,
      'duracion', m.duracion,
      'condicion', m.condicion,
      'notas', m.notas,
      -- Pastillas que quedan, solo si el medicamento tiene stock cargado.
      'forma', m.forma,
      'pastillas_restantes', ip.stock
    )
    order by m.hora_programada, m.nombre
  ), '[]'::jsonb)
  into v_medicamentos
  from medicamentos m
  left join inventario_pastillas ip on ip.id = m.inventario_id
  where m.usuario_id = v_uid
    and (m.fecha_fin is null or v_hoy_ar <= m.fecha_fin);

  -- Adherencia de los últimos 14 días: misma convención de fecha que la app
  -- (medicamentos_tomas.fecha es la fecha de Argentina desde 032) y misma
  -- regla de "aplica ese día" (066: medicamento_toca_en, igual a tocaEnFecha).
  select jsonb_build_object(
    'dias', 14,
    'programadas', coalesce(sum(x.prog), 0),
    'tomadas', coalesce(sum(x.tom), 0),
    'porcentaje', case when coalesce(sum(x.prog), 0) = 0 then null
                       else round(100.0 * sum(x.tom) / sum(x.prog)) end,
    'por_dia', coalesce(jsonb_agg(
      jsonb_build_object('fecha', x.d, 'programadas', x.prog, 'tomadas', x.tom)
      order by x.d
    ), '[]'::jsonb)
  )
  into v_adherencia
  from (
    select
      dd.d,
      pr.prog,
      least(tm.tom, pr.prog) as tom
    from generate_series(0, 13) as g(n)
    cross join lateral (select v_hoy_ar - g.n as d) dd
    cross join lateral (
      select count(*)::int as prog
      from medicamentos m
      where m.usuario_id = v_uid
        and (m.created_at at time zone 'America/Argentina/Buenos_Aires')::date <= dd.d
        and medicamento_toca_en(
          m.dias_recurrentes, m.fecha_fin, m.fecha_inicio, m.intervalo_cantidad, m.intervalo_unidad, dd.d
        )
    ) pr
    cross join lateral (
      select count(*)::int as tom
      from medicamentos_tomas t
      where t.usuario_id = v_uid and t.fecha = dd.d and t.tomado
    ) tm
  ) x;

  -- Sin archivo_path / archivo_tipo / ids: nada que permita llegar a la imagen.
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'tipo', s.tipo,
      'fecha', s.fecha,
      'resumen', s.resumen,
      'valores', s.valores
    )
    order by s.fecha desc nulls last, s.created_at desc
  ), '[]'::jsonb)
  into v_estudios
  from (
    select e.tipo, e.fecha, e.resumen, e.valores, e.created_at
    from estudios e
    where e.usuario_id = v_uid and e.estado = 'listo'
    order by e.fecha desc nulls last, e.created_at desc
    limit 5
  ) s;

  -- 058: mediciones de los últimos 30 días (las más nuevas, máximo 60). Sin
  -- notas (texto libre) ni ids.
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'tipo', s.tipo,
      'nombre_otra', s.nombre_otra,
      'unidad_otra', s.unidad_otra,
      'valor', s.valor,
      'valor_secundario', s.valor_secundario,
      'contexto', s.contexto,
      'medido_at', s.medido_at
    )
    order by s.medido_at desc
  ), '[]'::jsonb)
  into v_mediciones
  from (
    select m.tipo, m.nombre_otra, m.unidad_otra, m.valor, m.valor_secundario, m.contexto, m.medido_at
    from mediciones m
    where m.usuario_id = v_uid and m.medido_at >= now() - interval '30 days'
    order by m.medido_at desc
    limit 60
  ) s;

  return jsonb_build_object(
    'generado_en', now(),
    'vigente_hasta', v_expira,
    'paciente', v_paciente,
    'condiciones', coalesce(v_perfil.condiciones, '[]'::jsonb),
    'alergias', to_jsonb(coalesce(v_perfil.alergias, '{}'::text[])),
    'medicamentos', v_medicamentos,
    'adherencia', v_adherencia,
    'estudios', v_estudios,
    'mediciones', v_mediciones,
    'contacto_emergencia', jsonb_build_object(
      'nombre', v_perfil.contacto_emergencia_nombre,
      'telefono', v_perfil.contacto_emergencia_telefono
    )
  );
end;
$$;

revoke execute on function resumen_profesional(text) from public;
grant execute on function resumen_profesional(text) to anon, authenticated;
