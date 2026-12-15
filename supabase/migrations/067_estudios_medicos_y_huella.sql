-- 067: médicos de un estudio y huella del archivo.
-- Médicos (nombre y matrícula, como están impresos).
-- Los lee la IA al analizar el estudio y se muestran en su detalle.
-- Forma: [{"nombre": "Dra. Ana Pérez", "matricula": "MN 123456" | null}], máx. 5.
-- Sin esta migración el estudio se guarda igual, sin los médicos.
-- Las policies de `estudios` son por fila: la columna nueva queda cubierta.

alter table public.estudios
  add column if not exists medicos jsonb;

-- Huella (sha256 en hex) del archivo subido: para avisar "ya subiste este
-- estudio" antes de volver a leerlo. Sin ella no hay aviso por archivo igual.
alter table public.estudios
  add column if not exists archivo_hash text;

create index if not exists idx_estudios_usuario_hash
  on public.estudios (usuario_id, archivo_hash)
  where archivo_hash is not null;
