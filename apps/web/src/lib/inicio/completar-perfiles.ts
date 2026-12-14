// "Completá los perfiles" (Inicio): lo que el onboarding ya no pregunta
// (turnos y mediciones, decisión 2026-12-14) se ofrece en UNA sola tarjeta,
// con un botón por persona a la que le falta. Puro, sin I/O.

/** Desde cuándo: 3 h después de terminar el onboarding de la cuenta. */
export const COMPLETAR_DESDE_MS = 3 * 60 * 60 * 1000;
/**
 * Hasta cuándo: 14 días. Así quien terminó el onboarding hace meses no la ve
 * de golpe con una actualización.
 */
export const COMPLETAR_HASTA_MS = 14 * 24 * 60 * 60 * 1000;

export type PersonaCompletar = {
  id: string;
  nombre: string;
  esPropio: boolean;
  puedeEditar: boolean;
  tieneTurnos: boolean;
  tieneMonitoreo: boolean;
};

export type Pendientes = { turnos: PersonaCompletar[]; mediciones: PersonaCompletar[] };

/** ¿Estamos entre las 3 h y los 14 días después del onboarding? */
export function dentroDeVentanaCompletar(onboardingCompletadoAt: string | null | undefined, ahora: Date): boolean {
  if (!onboardingCompletadoAt) return false;
  const desde = Date.parse(onboardingCompletadoAt);
  if (Number.isNaN(desde)) return false;
  const pasaron = ahora.getTime() - desde;
  return pasaron >= COMPLETAR_DESDE_MS && pasaron <= COMPLETAR_HASTA_MS;
}

/** null = no se muestra la tarjeta (fuera de la ventana o nada pendiente). */
export function pendientesCompletar(p: {
  onboardingCompletadoAt: string | null | undefined;
  ahora: Date;
  personas: PersonaCompletar[];
}): Pendientes | null {
  if (!dentroDeVentanaCompletar(p.onboardingCompletadoAt, p.ahora)) return null;

  // "Vos" primero, después la familia en el orden en que llega.
  const editables = [...p.personas].filter((x) => x.puedeEditar).sort((a, b) => Number(b.esPropio) - Number(a.esPropio));
  const turnos = editables.filter((x) => !x.tieneTurnos);
  const mediciones = editables.filter((x) => !x.tieneMonitoreo);
  return turnos.length === 0 && mediciones.length === 0 ? null : { turnos, mediciones };
}
