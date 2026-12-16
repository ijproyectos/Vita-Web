// "Cada cierto tiempo" en el chat (migración 066): lo que manda el modelo
// (every_amount, every_unit, first_date) al intervalo del núcleo. PURO.
// La validación es la misma del formulario (`normalizarIntervalo`); la fecha
// de la primera toma nunca se inventa: sin ella se le pide al modelo que pregunte.

import { normalizarIntervalo, proximaFecha, textoIntervalo, type Intervalo, type ReglaToma } from "@/lib/medicamentos/frecuencia";

const UNIDAD_DEL_MODELO: Record<string, string> = { days: "dias", weeks: "semanas", months: "meses" };

export const UNIDADES_MODELO = Object.keys(UNIDAD_DEL_MODELO);

export type IntervaloDelModelo = { intervalo: Intervalo } | { error: string } | null;

/** null = no pidió "cada cierto tiempo". */
export function intervaloDelModelo(input: Record<string, unknown>): IntervaloDelModelo {
  const hayAlgo = [input.every_amount, input.every_unit, input.first_date].some((v) => v !== undefined && v !== null && v !== "");
  if (!hayAlgo) return null;
  if (input.first_date === undefined || input.first_date === null || input.first_date === "") {
    return {
      error:
        "Falta first_date (YYYY-MM-DD): preguntale a la persona cuándo le toca la próxima toma (o cuándo fue la última) y no inventes la fecha. No se guardó nada.",
    };
  }
  const intervalo = normalizarIntervalo({
    cantidad: input.every_amount,
    unidad: UNIDAD_DEL_MODELO[String(input.every_unit)] ?? input.every_unit,
    desde: input.first_date,
  });
  if (!intervalo) {
    return {
      error:
        "Intervalo inválido: every_amount es un entero de 1 a 365, every_unit es days, weeks o months y first_date es una fecha real (YYYY-MM-DD). No se guardó nada.",
    };
  }
  return { intervalo };
}

/** Lo que el modelo ve del intervalo de un remedio guardado: cada cuánto y la próxima (la calcula la app, no el modelo). */
export function intervaloParaModelo(m: ReglaToma, hoy: string): { every: string; next_date: string | null } | null {
  const every = textoIntervalo(m);
  if (!every) return null;
  return { every, next_date: proximaFecha(m, hoy) };
}
