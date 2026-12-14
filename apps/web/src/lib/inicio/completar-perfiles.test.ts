import { describe, expect, it } from "vitest";
import { pendientesCompletar } from "./completar-perfiles";

const base = { onboardingCompletadoAt: "2026-12-14T12:00:00.000Z", puedeEditar: true, tieneTurnos: false, tieneMonitoreo: false };
const ahora = new Date("2026-12-15T12:00:00.000Z");

describe("pendientesCompletar", () => {
  it("no se muestra antes de las 3 horas ni después de 14 días", () => {
    expect(pendientesCompletar({ ...base, ahora: new Date("2026-12-14T14:59:00.000Z") })).toBeNull();
    expect(pendientesCompletar({ ...base, ahora: new Date("2026-12-14T15:00:00.000Z") })).toEqual({ turnos: true, mediciones: true });
    expect(pendientesCompletar({ ...base, ahora: new Date("2026-12-28T12:00:01.000Z") })).toBeNull();
  });
  it("lo que ya está cargado no se ofrece; sin nada pendiente no hay tarjeta", () => {
    expect(pendientesCompletar({ ...base, ahora, tieneTurnos: true })).toEqual({ turnos: false, mediciones: true });
    expect(pendientesCompletar({ ...base, ahora, tieneTurnos: true, tieneMonitoreo: true })).toBeNull();
  });
  it("no se ofrece a quien solo puede mirar, ni sin onboarding", () => {
    expect(pendientesCompletar({ ...base, ahora, puedeEditar: false })).toBeNull();
    expect(pendientesCompletar({ ...base, ahora, onboardingCompletadoAt: null })).toBeNull();
    expect(pendientesCompletar({ ...base, ahora, onboardingCompletadoAt: "no es fecha" })).toBeNull();
  });
});
