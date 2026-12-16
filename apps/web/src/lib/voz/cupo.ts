import "server-only";

import { inicioVentana, segundosHastaFinDeVentana } from "@/lib/limites/logica";
import { createAdminClient } from "@/lib/supabase/admin";

// Tope diario de voz (día calendario de Argentina), además del límite por minuto. Migración 069.
export const CUPOS_VOZ = {
  // Caracteres que se sintetizan.
  hablar: { persona: 20_000, global: 500_000 },
  // Bytes de audio que se transcriben.
  transcribir: { persona: 20 * 1024 * 1024, global: 500 * 1024 * 1024 },
} as const;

export const CODIGO_CUPO_VOZ = "cupo_voz";
export const MENSAJE_CUPO_PERSONA = "Ya usaste la voz de vita por hoy. Podés seguir escribiendo; mañana vuelve.";
export const MENSAJE_CUPO_GLOBAL = "La voz de vita no está disponible por hoy. Podés seguir escribiendo; mañana vuelve.";

export type ResultadoCupoVoz = { ok: true } | { ok: false; mensaje: string; reintentarEnSegundos: number };

/**
 * Descuenta del cupo de la persona y del global en un solo paso. Falla ABIERTO (sin la 069 o con la base caída
 * queda el límite por minuto). Se llama después de autenticar; `usuarioId` sale de la sesión.
 */
export async function consumirCupoVoz(usuarioId: string, tipo: keyof typeof CUPOS_VOZ, cantidad: number): Promise<ResultadoCupoVoz> {
  try {
    const ahora = Date.now();
    const { data, error } = await createAdminClient().rpc("consumir_cupos", {
      p_claves: [`voz:${tipo}:u:${usuarioId}:dia`, `voz:${tipo}:global:dia`],
      p_ventana_inicio: inicioVentana(ahora, "dia").toISOString(),
      p_cantidad: cantidad,
      p_maximos: [CUPOS_VOZ[tipo].persona, CUPOS_VOZ[tipo].global],
    });
    if (error) {
      console.warn("cupo de voz: no se pudo contar", error.code ?? "");
      return { ok: true };
    }
    if (data !== 1 && data !== 2) return { ok: true };
    if (data === 2) console.error("cupo de voz: se alcanzó el tope global diario de", tipo);
    return {
      ok: false,
      mensaje: data === 1 ? MENSAJE_CUPO_PERSONA : MENSAJE_CUPO_GLOBAL,
      reintentarEnSegundos: segundosHastaFinDeVentana(ahora, "dia"),
    };
  } catch {
    console.warn("cupo de voz: no se pudo verificar");
    return { ok: true };
  }
}
