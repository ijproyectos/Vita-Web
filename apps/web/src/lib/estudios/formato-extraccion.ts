import { z } from "zod";
import type { DatosExtraidos, EstadoValor, MedicoEstudio, ValorEstudio } from "./tipos";

// Formato CORTO que se le pide a la IA al leer un estudio: todo lo que puede
// faltar se omite en vez de escribir null, y "normal" no se escribe. Así un
// laboratorio largo entra holgado en el tope de respuesta (TOPE_RESPUESTA_ESTUDIO)
// y se paga menos. `aDatosExtraidos` lo pasa al formato de siempre de la app.

/** Tope de tokens de la respuesta al leer un estudio (solo un techo: se paga lo que escribe). */
export const TOPE_RESPUESTA_ESTUDIO = 3800;

const ValorCortoSchema = z.object({
  nombre: z.string().describe("Nombre del parámetro, ej. 'Hemoglobina'."),
  valor: z.string().describe("Solo el resultado, sin la unidad, ej. '14,2'. Respetá el formato impreso."),
  unidad: z.string().describe("Unidad impresa junto al resultado, ej. 'g/dL'. Omitila si no figura.").optional(),
  min: z
    .number()
    .describe("Límite inferior del rango de referencia IMPRESO. Omitilo si no está impreso o no tiene límite inferior.")
    .optional(),
  max: z
    .number()
    .describe("Límite superior del rango de referencia IMPRESO. Omitilo si no está impreso o no tiene límite superior.")
    .optional(),
  rango: z
    .string()
    .describe(
      "Rango de referencia como está impreso, SOLO si no se puede expresar con min/max (ej. 'Negativo', 'Deseable: menor de 200'). Nunca junto con min/max."
    )
    .optional(),
  // Texto y no enum: Anthropic no hace cumplir el enum (llega como descripción) y
  // un "Alto" con mayúscula haría fallar la validación de TODA la respuesta.
  estado: z
    .string()
    .describe(
      "'alto' o 'bajo', solo si el resultado está fuera del rango impreso o el documento lo marca (H/L, asterisco). Omitilo si es normal o no hay rango."
    )
    .optional(),
});

const MedicoCortoSchema = z.object({
  nombre: z.string().describe("Nombre del profesional tal como está impreso, ej. 'Dra. Ana Pérez'."),
  matricula: z
    .string()
    .describe("Matrícula tal como está impresa, con su tipo, ej. 'MN 123456' o 'MP 4567'. Omitila si no figura.")
    .optional(),
});

export const EstudioCortoSchema = z.object({
  tipo: z
    .string()
    .describe(
      "Nombre corto del estudio, ej. 'Análisis de sangre completo', 'Radiografía de tórax'. Sin listar entre paréntesis lo que incluye. Omitilo si no se puede determinar."
    )
    .optional(),
  fecha: z
    .string()
    .describe("Fecha del estudio en formato YYYY-MM-DD, SOLO si está en el documento. Omitila si no figura.")
    .optional(),
  lugar: z
    .string()
    .describe("Laboratorio, clínica u hospital que hizo el estudio, como está impreso. Omitilo si no figura.")
    .optional(),
  medicos: z
    .array(MedicoCortoSchema)
    .describe("Médicos que firman, informan o solicitan el estudio, SOLO si están impresos. Omitilo si no figura ninguno.")
    .optional(),
  resumen: z.string().describe("Resumen breve (1-2 oraciones) del contenido o hallazgos del estudio, en español."),
  valores: z
    .array(ValorCortoSchema)
    .describe("Valores/mediciones visibles. Array vacío si no aplica. NUNCA inventes rangos: solo los impresos en el documento."),
});

export type EstudioCorto = z.infer<typeof EstudioCortoSchema>;

function estadoDe(texto: string | undefined): EstadoValor | null {
  const t = texto?.trim().toLowerCase();
  return t === "alto" || t === "bajo" ? t : null;
}

/** Pasa la respuesta corta al formato de siempre (sin estado = normal si hay rango impreso). */
export function aDatosExtraidos(corto: EstudioCorto): DatosExtraidos {
  return {
    tipo: corto.tipo ?? null,
    fecha: corto.fecha ?? null,
    resumen: corto.resumen,
    lugar: corto.lugar ?? null,
    medicos: (corto.medicos ?? []).map((m): MedicoEstudio => ({ nombre: m.nombre, matricula: m.matricula ?? null })),
    valores: corto.valores.map((v): ValorEstudio => {
      const min = v.min ?? null;
      const max = v.max ?? null;
      const rango_texto = v.rango ?? null;
      const tieneRango = min !== null || max !== null || rango_texto !== null;
      return {
        nombre: v.nombre,
        valor: v.valor,
        unidad: v.unidad ?? null,
        rango_min: min,
        rango_max: max,
        rango_texto,
        estado: estadoDe(v.estado) ?? (tieneRango ? "normal" : null),
      };
    }),
  };
}
