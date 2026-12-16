import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { rechazoDeReclamo, reclamarVinculoComoElder } from "./nucleo";
import type { ResultadoReclamoElder } from "./tipos";

// Freno de intentos de los códigos de 6 dígitos (migración 069). Uso sancionado del admin client: las funciones
// son solo de service_role. La cuenta sale SIEMPRE de la sesión, nunca de un input del cliente.

type Cliente = SupabaseClient;

/** La 069 todavía no está aplicada. */
function faltaFuncion(error: { code?: string }): boolean {
  return error.code === "PGRST202" || error.code === "42883";
}

/**
 * Canje con sesión: cuenta los fallos por cuenta, IP y en total. Sin la 069 usa la RPC anterior con la sesión
 * (como antes); cualquier otro error falla cerrado.
 */
export async function reclamarVinculoConFreno(
  sesion: Cliente,
  datos: { usuarioId: string; codigo: string; ipHash: string | null }
): Promise<ResultadoReclamoElder> {
  let respuesta;
  try {
    respuesta = await createAdminClient().rpc("reclamar_vinculo_con_freno", {
      p_usuario: datos.usuarioId,
      p_codigo: datos.codigo,
      p_ip_hash: datos.ipHash,
    });
  } catch {
    console.error("freno de códigos: sin cliente admin o sin red");
    return rechazoDeReclamo("error");
  }
  const { data, error } = respuesta;
  if (error) {
    if (faltaFuncion(error)) return reclamarVinculoComoElder(sesion, datos.codigo);
    console.error("freno de códigos: no se pudo reclamar", error.code);
    return rechazoDeReclamo("error");
  }
  const fila = (data as { vp_estado: string; vp_cuidador_id: string; vp_nombre: string }[] | null)?.[0];
  if (!fila) return rechazoDeReclamo("sin datos del cuidador");
  if (fila.vp_estado !== "ok") return rechazoDeReclamo(fila.vp_estado);
  return { cuidadorId: fila.vp_cuidador_id, nombre: fila.vp_nombre };
}

/**
 * Ingreso sin sesión: anota el intento ANTES de buscar el código; `liberar` lo borra si el código existía.
 * null = bloqueado. Sin la 069 no frena (queda el freno por IP de `intentos_codigo`); otro error bloquea.
 */
export async function reservarIntentoCodigo(admin: Cliente, ipHash: string): Promise<{ liberar: () => Promise<void> } | null> {
  const { data, error } = await admin.rpc("reservar_intento_codigo", { p_ip_hash: ipHash });
  if (error) return faltaFuncion(error) ? { liberar: async () => undefined } : null;
  if (data === null) return null;
  return {
    liberar: async () => {
      await admin.rpc("liberar_intento_codigo", { p_id: data });
    },
  };
}
