// Tipos y helpers puros de Avisos (centro de notificaciones + preferencias).
// Sin `server-only` a propósito: los componentes de cliente (config, lista)
// importan de acá las mismas reglas que usa el cron.
import { minutosDelDia } from "@/lib/tiempo-ar";

export type TipoAviso =
  | "dosis"
  | "dosis_segundo"
  | "dosis_pospuesta"
  // La noche anterior a un remedio "cada cierto tiempo" de más de 10 días (066), solo a la persona.
  | "dosis_dia_antes"
  | "dosis_vencida_cuidador"
  | "dosis_resuelta_cuidador"
  | "recordatorio_familiar"
  // "Hora de medir…" de un plan de "Nuevo monitoreo".
  | "medicion"
  // Quien invitó se entera de que aceptaron.
  | "invitacion_aceptada"
  // La persona no tiene avisos activos: a sus cuidadores Admin.
  | "medicion_persona"
  | "turno_dia_antes"
  | "turno_2h"
  | "turno_hoy"
  | "turno_persona_hoy"
  | "stock_bajo"
  | "resumen_dia_persona"
  | "turno_persona_dia_antes"
  | "stock_bajo_persona"
  | "persona_en_vita"
  // Saludo de cumpleaños (09:00 AR): a la propia persona y a sus cuidadores.
  | "cumpleanos"
  | "cumpleanos_persona"
  // "Voy a ir acompañado" de un turno: a los cuidadores, al guardarlo o cambiar día/hora, y el día anterior.
  | "turno_acompanado"
  | "turno_acompanado_dia_antes"
  // SOS explícito de la persona cuidada (modo simple): no depende de ninguna preferencia.
  | "pedido_ayuda"
  // Algo que vita notó en los datos de la persona (observaciones por reglas, migración 062).
  | "observacion"
  // Mensaje enviado a mano por un administrador de vita desde el panel (/adminvita).
  | "admin_mensaje";

export type Aviso = {
  id: string;
  usuario_id: string;
  tipo: string;
  titulo: string;
  cuerpo: string;
  url: string | null;
  datos: Record<string, unknown>;
  /** Persona cuidada a la que se refiere (feed del cuidador); null = aviso propio. Migración 028. */
  persona_id: string | null;
  leido_at: string | null;
  created_at: string;
};

export const ESPERAS_CUIDADOR = [
  { min: 30, label: "30 min" },
  { min: 60, label: "1 hora" },
  { min: 120, label: "2 horas" },
] as const;

export type PreferenciasAvisos = {
  /** "HH:MM" o null (sin silencio). Ambos null o ambos presentes. */
  silencio_desde: string | null;
  silencio_hasta: string | null;
  espera_cuidador_min: number;
  recordatorio_dosis: boolean;
  aviso_turnos: boolean;
  stock_bajo: boolean;
  // --- Como CUIDADOR (migración 028; bloque "Avisos de {persona}") ---
  /** Avisarme si la persona no confirma una toma. */
  pendiente_persona: boolean;
  /** Resumen de las 21:00 ("Elsa tomó 4 de 5 hoy"). */
  resumen_dia: boolean;
  /** Remedio por terminarse de la persona (solo cuidadores Admin). */
  stock_persona: boolean;
  /** Turno de la persona mañana. */
  turnos_persona: boolean;
  /** "Observaciones de vita" (migración 062): lo que vita nota en los datos, por push. Default prendido. */
  observaciones: boolean;
};

/** Sin fila en `preferencias_avisos`: todo activado, sin silencio, 30 min. */
export const PREFERENCIAS_POR_DEFECTO: PreferenciasAvisos = {
  silencio_desde: null,
  silencio_hasta: null,
  espera_cuidador_min: 30,
  recordatorio_dosis: true,
  aviso_turnos: true,
  stock_bajo: true,
  pendiente_persona: true,
  resumen_dia: true,
  stock_persona: true,
  turnos_persona: false,
  observaciones: true,
};

/** Claves booleanas que se pueden cambiar de a una (toggles instantáneos). */
export const CLAVES_BOOLEANAS = [
  "recordatorio_dosis",
  "aviso_turnos",
  "stock_bajo",
  "pendiente_persona",
  "resumen_dia",
  "stock_persona",
  "turnos_persona",
  "observaciones",
] as const;
export type ClaveBooleana = (typeof CLAVES_BOOLEANAS)[number];

/** Las que viven en columnas de la migración 028. */
export const CLAVES_FAMILIA: readonly ClaveBooleana[] = ["pendiente_persona", "resumen_dia", "stock_persona", "turnos_persona"];

/** Rango sugerido al prender el silencio por primera vez (el del diseño). */
export const SILENCIO_SUGERIDO = { desde: "23:00", hasta: "07:00" } as const;

export const MINUTOS_POSPONER_SERVIDOR = 15;

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export function esHoraValida(valor: unknown): valor is string {
  return typeof valor === "string" && HHMM.test(valor);
}

/** "23:00:00" (columna time de Postgres) -> "23:00". */
export function recortarHora(valor: string | null | undefined): string | null {
  if (!valor) return null;
  return valor.slice(0, 5);
}


/**
 * ¿`ahoraHHMM` (hora AR) cae dentro del silencio nocturno? El rango puede
 * cruzar la medianoche (23:00 -> 07:00). Sin silencio configurado: false.
 */
export function enSilencioNocturno(
  prefs: Pick<PreferenciasAvisos, "silencio_desde" | "silencio_hasta">,
  ahoraHHMM: string
): boolean {
  if (!prefs.silencio_desde || !prefs.silencio_hasta) return false;
  const desde = minutosDelDia(prefs.silencio_desde);
  const hasta = minutosDelDia(prefs.silencio_hasta);
  const ahora = minutosDelDia(ahoraHHMM);
  if (desde === hasta) return false;
  return desde < hasta ? ahora >= desde && ahora < hasta : ahora >= desde || ahora < hasta;
}

/** Minutos transcurridos desde `programadaHHMM` hasta `ahoraHHMM`, módulo 24 h. */
export function minutosDesde(programadaHHMM: string, ahoraHHMM: string): number {
  return (minutosDelDia(ahoraHHMM) - minutosDelDia(programadaHHMM) + 1440) % 1440;
}
