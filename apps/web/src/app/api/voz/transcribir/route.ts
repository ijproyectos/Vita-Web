import { NextResponse } from "next/server";
import { LIMITES_VOZ } from "@/lib/limites/logica";
import { CODIGO_CUPO_VOZ, consumirCupoVoz } from "@/lib/voz/cupo";
import { verificarLimitePedidos } from "@/lib/limites/nucleo";
import { createClientConDispositivo } from "@/lib/supabase/dispositivo";
import { transcribirAudio } from "@/lib/voz/nucleo";
import { respuestaSiSuspendida } from "@/lib/suspensiones/guardia";

export const runtime = "nodejs";
// Segundos; literal estático. Alineado con PRESUPUESTO_RESPUESTA_MS (lib/ai/presupuesto.ts).
export const maxDuration = 26;

// Un turno de voz son segundos de audio; 10 MB es holgado y corta abusos.
const MAX_BYTES_AUDIO = 10 * 1024 * 1024;

export async function POST(request: Request) {
  const supabase = await createClientConDispositivo();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "No autenticado." }, { status: 401 });
  }

  const suspendida = await respuestaSiSuspendida();
  if (suspendida) return suspendida;

  // Límite de pedidos por usuario (migración 035; falla abierto).
  const pedidos = await verificarLimitePedidos({ usuarioId: user.id, headers: request.headers, limites: LIMITES_VOZ });
  if (!pedidos.ok) {
    return NextResponse.json(
      { error: pedidos.mensaje },
      { status: 429, headers: { "Retry-After": String(pedidos.reintentarEnSegundos) } }
    );
  }

  // Si el cliente declara el tamaño, se corta antes de leer el cuerpo entero.
  const largo = Number(request.headers.get("content-length"));
  if (Number.isFinite(largo) && largo > MAX_BYTES_AUDIO + 64 * 1024) {
    return NextResponse.json({ error: "El audio es demasiado grande (máximo 10 MB)." }, { status: 413 });
  }

  const formData = await request.formData();
  const archivo = formData.get("audio");

  if (!(archivo instanceof Blob)) {
    return NextResponse.json({ error: "Falta el audio a transcribir." }, { status: 400 });
  }

  if (archivo.size > MAX_BYTES_AUDIO) {
    return NextResponse.json({ error: "El audio es demasiado grande (máximo 10 MB)." }, { status: 413 });
  }
  if (!archivo.type.startsWith("audio/")) {
    return NextResponse.json({ error: "El archivo no es un audio." }, { status: 415 });
  }

  if (archivo.size === 0) {
    return NextResponse.json({ error: "Falta el audio a transcribir." }, { status: 400 });
  }

  // Tope diario por persona y global (migración 069; falla abierto).
  const cupo = await consumirCupoVoz(user.id, "transcribir", archivo.size);
  if (!cupo.ok) {
    return NextResponse.json(
      { error: cupo.mensaje, codigo: CODIGO_CUPO_VOZ },
      { status: 429, headers: { "Retry-After": String(cupo.reintentarEnSegundos) } }
    );
  }

  const resultado = await transcribirAudio(archivo, archivo.type);

  if ("error" in resultado) {
    return NextResponse.json({ error: resultado.error }, { status: 502 });
  }

  return NextResponse.json({ texto: resultado.texto });
}
