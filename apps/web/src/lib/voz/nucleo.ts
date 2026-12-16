import "server-only";

import { TIMEOUT_PROVEEDOR_VOZ_MS } from "@/lib/ai/presupuesto";
import type { ResultadoAudio, ResultadoTranscripcion } from "./tipos";

// Único punto de contacto con la API de transcripción de Groq (endpoint
// compatible con el formato de OpenAI, mismo modelo Whisper por debajo) —
// se usa Groq y no OpenAI directo porque su free tier no pide tarjeta.
// Mismo criterio que lib/estudios/extraer.ts para Anthropic: un solo
// archivo server-only, nunca lanza, quien llama siempre puede degradar
// (acá, dejar que el usuario tipee) si esto falla.
// Tope de cada llamada a un proveedor de voz: constante compartida con el presupuesto del chat
// (lib/ai/presupuesto.ts), para poder devolver un {error} prolijo antes de que la plataforma mate la función.
const ENDPOINT_TRANSCRIPCIONES = "https://api.groq.com/openai/v1/audio/transcriptions";

const ERROR_TRANSCRIPCION = "No se pudo transcribir el audio. Probá de nuevo o escribí el mensaje.";
const ERROR_SINTESIS = "No se pudo generar el audio.";

/** El cuerpo del proveedor queda en el log del servidor; al cliente nunca. */
async function registrarFalloProveedor(operacion: string, respuesta: Response): Promise<void> {
  const detalle = await respuesta.text().catch(() => "");
  console.error(`voz: el proveedor rechazó la ${operacion}`, respuesta.status, detalle.slice(0, 500));
}

/**
 * Transcribe un turno de audio grabado a texto en español. Nunca lanza:
 * si falta GROQ_API_KEY, si la API responde con error, o si la request
 * de red falla, devuelve {error} para que el llamador pueda avisarle al
 * usuario y dejarlo tipear en vez de romper el chat.
 */
export async function transcribirAudio(audio: Buffer | Blob, mimeType: string): Promise<ResultadoTranscripcion> {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    return { error: "La transcripción por voz no está disponible en este momento." };
  }

  try {
    const cuerpo = new FormData();
    const blob = audio instanceof Blob ? audio : new Blob([new Uint8Array(audio)], { type: mimeType });
    cuerpo.append("file", blob, "turno.webm");
    cuerpo.append("model", "whisper-large-v3-turbo");
    cuerpo.append("language", "es");

    const respuesta = await fetch(ENDPOINT_TRANSCRIPCIONES, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      body: cuerpo,
      signal: AbortSignal.timeout(TIMEOUT_PROVEEDOR_VOZ_MS),
    });

    if (!respuesta.ok) {
      await registrarFalloProveedor("transcripción", respuesta);
      return { error: ERROR_TRANSCRIPCION };
    }

    const datos = (await respuesta.json()) as { text?: string };
    const texto = datos.text?.trim();
    if (!texto) {
      return { error: "No se detectó voz en el audio grabado." };
    }

    return { texto };
  } catch (e) {
    console.error("voz: fallo al transcribir", e);
    return { error: ERROR_TRANSCRIPCION };
  }
}

// Voz elegida para vita: femenina, acento argentino (es-AR) — pedido
// explícito del usuario, no mexicana. Confirmado contra GET /v1/models de
// Deepgram (no contra la doc genérica): de las 17 voces en español del
// catálogo Aura-2, aura-2-antonia-es es la única con accent="Argentine".
const MODELO_VOZ_VITA = "aura-2-antonia-es";
// Voz del dispositivo de escritorio (persona jarvis): masculina, calma, profesional y clara (catálogo
// Aura-2 verificado con GET /v1/models: aura-2-alvaro-es, peninsular). Lista cerrada: el cliente elige una clave.
const VOCES = { vita: MODELO_VOZ_VITA, jarvis: "aura-2-alvaro-es" } as const;
export type VozTTS = keyof typeof VOCES;
export function leerVoz(valor: unknown): VozTTS {
  return valor === "jarvis" ? "jarvis" : "vita";
}
const endpointVoz = (voz: VozTTS) => `https://api.deepgram.com/v1/speak?model=${VOCES[voz]}`;

// El chat de vita usa emojis en el texto (ej. el saludo inicial "Hola 👋").
// Sin filtrarlos, el motor de TTS los pronuncia como palabras ("emoji de
// mano saludando") — se sacan solo acá, antes de sintetizar, sin tocar el
// texto que se ve en la burbuja del chat.
function quitarEmojis(texto: string): string {
  return texto
    .replace(/\p{Extended_Pictographic}/gu, "")
    .replace(/[‍️]/g, "")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

/**
 * Sintetiza la respuesta de vita a audio (mp3) con Deepgram Aura-2. Nunca
 * lanza, mismo criterio que transcribirAudio: si falta DEEPGRAM_API_KEY o
 * la API falla, devuelve {error} y quien llama simplemente no reproduce
 * nada — el chat de texto ya mostró la respuesta, no hay nada que romper.
 */
export async function generarAudio(texto: string, voz: VozTTS = "vita"): Promise<ResultadoAudio> {
  const apiKey = process.env.DEEPGRAM_API_KEY;
  if (!apiKey) {
    return { error: "La voz de vita no está disponible en este momento." };
  }

  const limpio = quitarEmojis(texto);
  if (!limpio) {
    return { error: "No hay texto para sintetizar." };
  }

  try {
    const respuesta = await fetch(endpointVoz(voz), {
      method: "POST",
      headers: {
        Authorization: `Token ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ text: limpio }),
      signal: AbortSignal.timeout(TIMEOUT_PROVEEDOR_VOZ_MS),
    });

    if (!respuesta.ok) {
      await registrarFalloProveedor("síntesis", respuesta);
      return { error: ERROR_SINTESIS };
    }

    return { audio: await respuesta.arrayBuffer() };
  } catch (e) {
    console.error("voz: fallo al sintetizar", e);
    return { error: ERROR_SINTESIS };
  }
}
