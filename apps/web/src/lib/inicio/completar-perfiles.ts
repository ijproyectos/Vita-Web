// "vita te puede recordar…" (Inicio): lo que el onboarding ya no pregunta
// (turnos y mediciones, decisión 2026-12-14), para el perfil ABIERTO, de a una
// cosa por vez (el orden lo pone la tarjeta). Puro, sin I/O.

/** Desde cuándo: 3 h después del onboarding de ese perfil. */
export const COMPLETAR_DESDE_MS = 3 * 60 * 60 * 1000;
/**
 * Hasta cuándo: 14 días. Así quien terminó el onboarding hace meses no la ve
 * de golpe con una actualización.
 */
export const COMPLETAR_HASTA_MS = 14 * 24 * 60 * 60 * 1000;

export type Pendientes = { turnos: boolean; mediciones: boolean };

/** ¿Estamos entre las 3 h y los 14 días después del onboarding? */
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
  const r = { turnos: !p.tieneTurnos, mediciones: !p.tieneMonitoreo };
  return r.turnos || r.mediciones ? r : null;
}
