"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/dal";
import * as estudiosNucleo from "@/lib/estudios/nucleo";
import { extraerDatosEstudio, TIPOS_SOPORTADOS } from "@/lib/estudios/extraer";
import { TAMANIO_MAXIMO_BYTES, type DatosExtraidos } from "@/lib/estudios/tipos";
import { perfilActivoEditable } from "@/lib/familia/perfil-activo";
import type { EstadoAccion } from "@/lib/acciones";
import { consumirUso, devolverUso } from "@/lib/plan-gratis/nucleo";
import { MENSAJE_LIMITE_ESTUDIOS } from "@/lib/plan-gratis/logica";

export type ResultadoAnalisis =
  | {
      status: "success";
      path: string;
      tipo: string;
      datos: DatosExtraidos | null;
      /** sha256 del archivo, para guardarlo con el estudio. */
      huella: string;
      /** Un estudio ya cargado con la misma fecha y nombre (otro archivo). */
      parecido: estudiosNucleo.EstudioParecido | null;
    }
  /** El MISMO archivo ya está cargado: no se subió ni se leyó (no gasta cupo). */
  | { status: "duplicado"; estudio: estudiosNucleo.EstudioParecido }
  | { status: "error"; message: string };

/**
 * Paso 1 del alta (V7 "Nuevo estudio"): sube el archivo y lo lee con IA, pero
 * todavía NO crea el estudio: el usuario revisa nombre/fecha/lugar y recién
 * ahí se guarda. El archivo queda en Storage desde ya, así que si cierra la
 * pantalla no se pierde (como mucho queda un huérfano limpiable). Si la IA
 * falla, `datos` es null y el usuario completa a mano.
 */
export async function analizarEstudioAction(formData: FormData): Promise<ResultadoAnalisis> {
  const usuario = await requireUser();
  const destino = await perfilActivoEditable();
  if (!destino.ok) return { status: "error", message: destino.message };
  const archivo = formData.get("archivo");
  if (!(archivo instanceof File) || archivo.size === 0) {
    return { status: "error", message: "Sacá una foto o elegí un archivo primero." };
  }
  if (archivo.size > TAMANIO_MAXIMO_BYTES) {
    return { status: "error", message: "El archivo pesa más de 10 MB. Probá con una foto más liviana o un PDF más chico." };
  }
  // Nunca se sube un formato que la IA no puede leer (HEIC, etc.).
  if (!TIPOS_SOPORTADOS.includes(archivo.type)) {
    return { status: "error", message: "Ese formato no lo puedo leer. Probá con una foto JPG/PNG o un PDF." };
  }
  let usoId: number | null = null;
  let supabase: Awaited<ReturnType<typeof createClient>> | null = null;
  try {
    supabase = await createClient();
    const bytes = Buffer.from(await archivo.arrayBuffer());
    const huella = createHash("sha256").update(bytes).digest("hex");
    // Mismo archivo ya cargado: se avisa ANTES de subir y de gastar IA o cupo.
    // "Subirlo igual" vuelve a llamar con `igual=1`.
    if (formData.get("igual") !== "1") {
      const repetido = await estudiosNucleo.buscarPorHuella(supabase, destino.perfil.id, huella);
      if (repetido) return { status: "duplicado", estudio: repetido };
    }
    // Plan gratis (migración 061): 1 análisis por mes por persona. Se chequea y se anota en un solo paso ANTES de
    // subir y de gastar IA, así no se puede superar en paralelo ni "recuperar" borrando el estudio después.
    const uso = await consumirUso(supabase, destino.perfil.id, "analizar_estudio");
    if (!uso.permitido) return { status: "error", message: MENSAJE_LIMITE_ESTUDIOS };
    usoId = uso.usoId;
    const { path, tipo } = await estudiosNucleo.subirArchivo(supabase, destino.perfil.id, archivo);
    const base64 = bytes.toString("base64");
    const resultado = await extraerDatosEstudio(usuario.id, base64, tipo);
    // Si la lectura falló no se gastó IA: no consume el cupo (el estudio se completa a mano).
    // Sin datos de salud: el motivo es un mensaje nuestro o el error del proveedor.
    if (!resultado.ok) console.warn("estudios: no se pudo leer el archivo:", resultado.error);
    if (!resultado.ok) await devolverUso(supabase, usoId);
    const datos = resultado.ok ? estudiosNucleo.sanearExtraccion(resultado.datos) : null;
    const parecido = datos ? await estudiosNucleo.buscarParecido(supabase, destino.perfil.id, { nombre: datos.tipo, fecha: datos.fecha, valores: datos.valores }) : null;
    return { status: "success", path, tipo, datos, huella, parecido };
  } catch (e) {
    if (supabase) await devolverUso(supabase, usoId);
    return { status: "error", message: e instanceof Error ? e.message : "No se pudo subir el estudio." };
  }
}

export type DatosGuardarEstudio = {
  path: string;
  tipo: string;
  nombre: string;
  /** "YYYY-MM-DD" o "". */
  fecha: string;
  lugar: string;
  /** Lo que leyó la IA en el paso 1 (resumen y valores); null si no pudo leer. */
  extraccion: DatosExtraidos | null;
  /** sha256 del archivo que devolvió el paso 1. */
  huella?: string;
};

/** Paso 2: guarda el estudio con lo que el usuario confirmó. */
export async function guardarEstudioAction(datos: DatosGuardarEstudio): Promise<EstadoAccion> {
  await requireUser();
  const destino = await perfilActivoEditable();
  if (!destino.ok) return { status: "error", message: destino.message };
  const pid = destino.perfil.id;
  // Todo lo que llega del cliente se re-valida acá: nunca se confía en el form.
  if (!datos || typeof datos !== "object" || typeof datos.path !== "string" || datos.path.length > 300 || !estudiosNucleo.esRutaDe(pid, datos.path)) {
    return { status: "error", message: "Ese archivo no es de esta persona." };
  }
  if (typeof datos.tipo !== "string" || !TIPOS_SOPORTADOS.includes(datos.tipo)) {
    return { status: "error", message: "Ese tipo de archivo no está soportado." };
  }
  const texto = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
  try {
    const supabase = await createClient();
    // La cuota se cobra al ANALIZAR (paso 1), que es lo que gasta IA: acá no se vuelve a contar.
    await estudiosNucleo.agregar(supabase, pid, {
      archivoPath: datos.path,
      archivoTipo: datos.tipo,
      extraccion: estudiosNucleo.sanearExtraccion(datos.extraccion),
      nombre: texto(datos.nombre, 120).trim() || null,
      fecha: texto(datos.fecha, 10).trim() || null,
      lugar: texto(datos.lugar, 120).trim() || null,
      archivoHash: typeof datos.huella === "string" ? datos.huella : null,
    });
  } catch (e) {
    return { status: "error", message: e instanceof Error ? e.message : "No se pudo guardar el estudio." };
  }
  revalidatePath("/app/mi-salud");
  return { status: "success" };
}

/** "Cambiar": el archivo subido en el paso 1 y nunca guardado se descarta. Nunca lanza. */
export async function descartarArchivoEstudioAction(path: string): Promise<void> {
  await requireUser();
  try {
    const destino = await perfilActivoEditable();
    if (!destino.ok) return;
    await estudiosNucleo.descartarArchivo(await createClient(), destino.perfil.id, path);
  } catch {
    /* best-effort */
  }
}

// Mismo contrato "nunca lanza" que el resto de las Server Actions del
// repo (EstadoAccion en rutina/actions.ts): el caller recibe {status,message}
// en vez de una excepción sin manejar si eliminar() falla.
export async function eliminarEstudioAction(estudioId: string): Promise<EstadoAccion> {
  // requireUser fuera del try: su redirect("/login") lanza NEXT_REDIRECT y
  // el catch lo convertiría en un mensaje de error en vez de redirigir.
  await requireUser();
  const destino = await perfilActivoEditable();
  if (!destino.ok) return { status: "error", message: destino.message };
  try {
    const supabase = await createClient();
    await estudiosNucleo.eliminar(supabase, destino.perfil.id, estudioId);
    revalidatePath("/app/mi-salud");
    return { status: "success" };
  } catch (e) {
    return { status: "error", message: e instanceof Error ? e.message : "No se pudo eliminar el estudio." };
  }
}
