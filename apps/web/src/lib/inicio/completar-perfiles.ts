// "vita te puede recordar…" (Inicio): lo que el onboarding ya no pregunta
// (turnos y mediciones, decisión 2026-12-14), para el perfil ABIERTO, de a una
// cosa por vez: primero mediciones (3 h), después turnos (6 h). Puro, sin I/O.

const HORA_MS = 60 * 60 * 1000;
/**
 * Cada tema tiene su hora, para que no salgan pegados (decisión 2026-12-14):
 * mediciones a las 3 h del onboarding y turnos a las 6 h.
 */
export const MEDICIONES_DESDE_MS = 3 * HORA_MS;
export const TURNOS_DESDE_MS = 6 * HORA_MS;
/** El primero que puede aparecer. */
export const COMPLETAR_DESDE_MS = MEDICIONES_DESDE_MS;
/**
 * Hasta cuándo: 14 días. Así quien terminó el onboarding hace meses no la ve
 * de golpe con una actualización.
 */
export const COMPLETAR_HASTA_MS = 14 * 24 * 60 * 60 * 1000;

/** Lo que ya puede mostrarse (pendiente y con su hora cumplida). */
export type Pendientes = { mediciones: boolean; turnos: boolean };

/** ¿Estamos entre las 3 h (el primer tema) y los 14 días después del onboarding? */
export function dentroDeVentanaCompletar(onboardingCompletadoAt: string | null | undefined, ahora: Date): boolean {
  if (!onboardingCompletadoAt) return false;
  const desde = Date.parse(onboardingCompletadoAt);
  if (Number.isNaN(desde)) return false;
  const pasaron = ahora.getTime() - desde;
  return pasaron >= COMPLETAR_DESDE_MS && pasaron <= COMPLETAR_HASTA_MS;
}

/** null = no se muestra la tarjeta (fuera de la ventana, sin permiso o nada pendiente). */
export function pendientesCompletar(p: {
  onboardingCompletadoAt: string | null | undefined;
  ahora: Date;
  puedeEditar: boolean;
  tieneTurnos: boolean;
  tieneMonitoreo: boolean;
}): Pendientes | null {
  if (!p.puedeEditar || !dentroDeVentanaCompletar(p.onboardingCompletadoAt, p.ahora)) return null;
  const pasaron = p.ahora.getTime() - Date.parse(p.onboardingCompletadoAt as string);
  const r = {
    mediciones: !p.tieneMonitoreo && pasaron >= MEDICIONES_DESDE_MS,
    turnos: !p.tieneTurnos && pasaron >= TURNOS_DESDE_MS,
  };
  return r.turnos || r.mediciones ? r : null;
}
