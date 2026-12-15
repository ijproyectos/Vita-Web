import "server-only";

import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { TIPO_PDF, type DatosExtraidos } from "./tipos";
import { registrarUsoIA, verificarLimiteDiario } from "@/lib/uso-ia/nucleo";
import { MODELO_RESUMEN } from "@/lib/ai/modelo";
import { esPdfProtegido } from "./texto-pdf-logica";
import { aDatosExtraidos, EstudioCortoSchema, TOPE_RESPUESTA_ESTUDIO } from "./formato-extraccion";
import { textoDePdf } from "./texto-pdf";

// Único punto de contacto con Anthropic para esto — mismo criterio que
// generar-plan.ts de NutrIA (server-only, un archivo, salida estructurada
// vía zod en vez de texto libre sin validar).
// Haiku: copiar datos de un estudio no necesita el modelo grande, y con Sonnet
// tardaba ~22 s (Netlify corta a los 10).
const MODEL = MODELO_RESUMEN;

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

export type ExtraccionResultado =
  | { ok: true; datos: DatosExtraidos }
  | { ok: false; error: string };

const MENSAJE_PDF_ILEGIBLE = {
  con_contrasena: "Este PDF tiene contraseña: no lo pudimos leer. El archivo se guarda igual.",
  sin_texto: "Este PDF es una imagen escaneada protegida: no lo pudimos leer. Probá subiendo una foto.",
  error: "No pudimos leer este PDF. El archivo se guarda igual.",
} as const;

const TIPOS_IMAGEN =["image/jpeg", "image/png", "image/gif", "image/webp"] as const;
export const TIPOS_SOPORTADOS: readonly string[] = [...TIPOS_IMAGEN, TIPO_PDF];

/**
 * Analiza la foto o el PDF de un estudio médico y extrae
 * tipo/fecha/resumen/valores. Nunca lanza — quien llama siempre puede
 * guardar el estudio igual (solo con el archivo) si esto falla, sea porque
 * no es legible, porque no hay ANTHROPIC_API_KEY configurada, o cualquier
 * otro error de red.
 */
export async function extraerDatosEstudio(
  usuarioId: string,
  imagenBase64: string,
  mediaType: string
): Promise<ExtraccionResultado> {
  // Antes esto caía a "image/jpeg" para cualquier tipo no soportado (ej.
  // HEIC, común en fotos de iPhone tomadas desde la galería) y mandaba los
  // bytes reales igual, etiquetados mal — la API podía "leer" una imagen
  // rota sin avisar. Mejor declinar de entrada, explícito, que mandar un
  // tipo falso.
  if (!TIPOS_SOPORTADOS.includes(mediaType)) {
    return {
      ok: false,
      error: `Formato no compatible para análisis automático (${mediaType || "desconocido"}). El archivo se guarda igual.`,
    };
  }

  // Límite diario por usuario (lib/uso-ia/nucleo.ts) — chequeado ANTES de
  // gastar nada: si ya lo superó, el estudio se guarda igual (mismo
  // camino que cualquier otra falla de extracción), solo que sin
  // consumir crédito de Anthropic para intentarlo.
  const limite = await verificarLimiteDiario(usuarioId);
  if (!limite.ok) {
    return { ok: false, error: limite.mensaje };
  }

  try {
    const esPdf = mediaType === TIPO_PDF;

    // Si el PDF trae texto, se manda el texto: es mucho más liviano que el PDF
    // entero (que viaja como imágenes de cada página) y la lectura tarda bastante
    // menos. Además Anthropic rechaza los PDF encriptados aunque se abran sin
    // clave (los de muchos portales de laboratorio): para esos el texto es la
    // única vía. Un PDF escaneado sin protección sigue yendo entero.
    let textoPdf: string | null = null;
    if (esPdf) {
      const bytes = Buffer.from(imagenBase64, "base64");
      const protegido = esPdfProtegido(bytes); // antes de leer: pdfjs puede quedarse con el buffer
      const leido = await textoDePdf(bytes);
      if (leido.ok) textoPdf = leido.texto;
      else if (protegido) return { ok: false, error: MENSAJE_PDF_ILEGIBLE[leido.motivo] };
    }

    // PDF va como bloque `document`; las fotos como `image`; un PDF protegido,
    // como texto. El tipo ya se validó arriba contra la lista de soportados.
    const bloqueArchivo = textoPdf
      ? ({ type: "text", text: `Texto extraído del PDF del estudio, renglón por renglón:\n\n${textoPdf}` } as const)
      : esPdf
        ? ({
            type: "document",
            source: { type: "base64", media_type: TIPO_PDF, data: imagenBase64 },
          } as const)
        : ({
            type: "image",
            source: { type: "base64", media_type: mediaType as (typeof TIPOS_IMAGEN)[number], data: imagenBase64 },
          } as const);

    const mensaje = await anthropic.messages.parse({
      model: MODEL,
      max_tokens: TOPE_RESPUESTA_ESTUDIO,
      // Sonnet 5 piensa por defecto y ese razonamiento sale del mismo tope que la
      // respuesta: tardaba ~30 s y cortaba el JSON a la mitad. Copiar datos de un
      // estudio no necesita razonar.
      thinking: { type: "disabled" },
      messages: [
        {
          role: "user",
          content: [
            bloqueArchivo,
            {
              type: "text",
              text: esPdf
                ? "Este es un PDF de un estudio médico (análisis de laboratorio, informe, etc.). Extraé la información visible. Para cada valor, separá resultado y unidad, y copiá el rango de referencia solo si está impreso en el documento (nunca lo completes de memoria)."
                : "Esta es una foto de un estudio médico (análisis de laboratorio, radiografía, informe, etc.). Extraé la información visible. Para cada valor, separá resultado y unidad, y copiá el rango de referencia solo si está impreso en el documento (nunca lo completes de memoria).",
            },
          ],
        },
      ],
      output_config: { format: zodOutputFormat(EstudioCortoSchema) },
    });

    await registrarUsoIA(usuarioId, {
      modelo: MODEL,
      inputTokens: mensaje.usage.input_tokens,
      outputTokens: mensaje.usage.output_tokens,
      cacheReadTokens: mensaje.usage.cache_read_input_tokens ?? 0,
      cacheWriteTokens: mensaje.usage.cache_creation_input_tokens ?? 0,
    });

    if (mensaje.stop_reason === "max_tokens") {
      return { ok: false, error: "El estudio es muy largo para leerlo entero. El archivo se guarda igual." };
    }
    if (!mensaje.parsed_output) {
      return { ok: false, error: "No se pudo interpretar la respuesta del modelo." };
    }

    return { ok: true, datos: aDatosExtraidos(mensaje.parsed_output) };
  } catch (e) {
    // Si la respuesta llega cortada, `parse` lanza antes de ver stop_reason.
    if (e instanceof Error && e.message.includes("Failed to parse structured output")) {
      return { ok: false, error: "El estudio es muy largo para leerlo entero. El archivo se guarda igual." };
    }
    return { ok: false, error: e instanceof Error ? e.message : "Error desconocido." };
  }
}
