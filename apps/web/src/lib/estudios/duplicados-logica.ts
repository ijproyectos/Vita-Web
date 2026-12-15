// Reglas puras para avisar "ya tenés este estudio" (sin base de datos).

/** Huella sha256 en hex, como la calcula la subida. */
export function esHuellaValida(h: string): boolean {
  return /^[0-9a-f]{64}$/.test(h);
}

/** Nombre de estudio comparable: sin tildes, sin mayúsculas y con un solo espacio. */
export function normalizarNombreEstudio(nombre: string | null | undefined): string {
  return (nombre ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** El nombre sin lo que va entre paréntesis: "Análisis de sangre (hemograma…)" -> "analisis de sangre". */
export function nombreBase(nombre: string | null | undefined): string {
  return normalizarNombreEstudio((nombre ?? "").replace(/\([^)]*\)?/g, " "));
}

/**
 * ¿Parece el mismo estudio? Se llama solo con estudios de la MISMA fecha. Alcanza
 * con el mismo nombre base o con que coincida la mitad o más de los resultados
 * (la IA no siempre nombra igual un mismo estudio).
 */
export function pareceElMismo(
  nuevo: { nombre: string | null; valores: string[] },
  existente: { nombre: string | null; valores: string[] }
): boolean {
  const a = nombreBase(nuevo.nombre);
  if (a && a === nombreBase(existente.nombre)) return true;
  const nuevos = new Set(nuevo.valores.map(normalizarNombreEstudio).filter(Boolean));
  const viejos = new Set(existente.valores.map(normalizarNombreEstudio).filter(Boolean));
  if (nuevos.size === 0 || viejos.size === 0) return false;
  let comunes = 0;
  for (const v of nuevos) if (viejos.has(v)) comunes++;
  return comunes / Math.min(nuevos.size, viejos.size) >= 0.5;
}
