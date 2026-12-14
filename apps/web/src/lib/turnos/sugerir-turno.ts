// Inicio ofrece "¿Tenés algún turno médico?" un rato después del onboarding,
// que ya no pregunta los turnos (decisión 2026-12-14). Puro, sin I/O.

/** Desde cuándo se muestra: 3 h después de terminar el onboarding. */
export const SUGERIR_TURNO_DESDE_MS = 3 * 60 * 60 * 1000;
/**
 * Hasta cuándo: 14 días. Así quien terminó el onboarding hace meses no la ve
 * de golpe con una actualización.
 */
export const SUGERIR_TURNO_HASTA_MS = 14 * 24 * 60 * 60 * 1000;

export function mostrarSugerenciaTurno(p: {
  onboardingCompletadoAt: string | null | undefined;
  ahora: Date;
  hayTurnos: boolean;
  puedeEditar: boolean;
}): boolean {
  if (!p.puedeEditar || p.hayTurnos || !p.onboardingCompletadoAt) return false;
  const desde = Date.parse(p.onboardingCompletadoAt);
  if (Number.isNaN(desde)) return false;
  const pasaron = p.ahora.getTime() - desde;
  return pasaron >= SUGERIR_TURNO_DESDE_MS && pasaron <= SUGERIR_TURNO_HASTA_MS;
}
