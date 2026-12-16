-- Nota: escrita pero NO aplicada. Aplicar SOLO después de que el código que usa reclamar_vinculo_con_freno esté
-- desplegado (con el código anterior, canjear un código dejaría de andar). `psql -1 -f` y registrar en
-- schema_migrations.
--
-- Cierra la fuerza bruta: nadie con sesión puede llamar a reclamar_vinculo_como_elder directo por PostgREST.
-- La sigue ejecutando reclamar_vinculo_con_freno (security definer, mismo dueño).
--
-- Rollback: grant execute on function public.reclamar_vinculo_como_elder(text) to authenticated;

do $$
begin
  if to_regprocedure('public.reclamar_vinculo_con_freno(uuid,text,text)') is null then
    raise exception 'revocar_reclamo_directo: falta la migración 069';
  end if;
end;
$$;

revoke execute on function public.reclamar_vinculo_como_elder(text) from public, anon, authenticated;
