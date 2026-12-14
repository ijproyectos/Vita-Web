import { describe, expect, it } from "vitest";
import { mostrarSugerenciaTurno } from "./sugerir-turno";

const FIN = "2026-12-14T12:00:00.000Z";
const base = { onboardingCompletadoAt: FIN, hayTurnos: false, puedeEditar: true };
const a = (iso: string) => new Date(iso);

describe("mostrarSugerenciaTurno", () => {
  it("no se ve antes de las 3 horas", () => {
    expect(mostrarSugerenciaTurno({ ...base, ahora: a("2026-12-14T14:59:00.000Z") })).toBe(false);
  });
  it("se ve a partir de las 3 horas", () => {
    expect(mostrarSugerenciaTurno({ ...base, ahora: a("2026-12-14T15:00:00.000Z") })).toBe(true);
    expect(mostrarSugerenciaTurno({ ...base, ahora: a("2026-12-20T09:00:00.000Z") })).toBe(true);
  });
  it("deja de verse a los 14 días", () => {
    expect(mostrarSugerenciaTurno({ ...base, ahora: a("2026-12-28T12:00:01.000Z") })).toBe(false);
  });
  it("no se ve si ya hay un turno, sin permiso o sin onboarding", () => {
    const ahora = a("2026-12-15T12:00:00.000Z");
    expect(mostrarSugerenciaTurno({ ...base, ahora, hayTurnos: true })).toBe(false);
    expect(mostrarSugerenciaTurno({ ...base, ahora, puedeEditar: false })).toBe(false);
    expect(mostrarSugerenciaTurno({ ...base, ahora, onboardingCompletadoAt: null })).toBe(false);
    expect(mostrarSugerenciaTurno({ ...base, ahora, onboardingCompletadoAt: "no es fecha" })).toBe(false);
  });
});
