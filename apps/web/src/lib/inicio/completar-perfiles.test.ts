import { describe, expect, it } from "vitest";
import { pendientesCompletar, type PersonaCompletar } from "./completar-perfiles";

const FIN = "2026-12-14T12:00:00.000Z";
const yo: PersonaCompletar = { id: "yo", nombre: "Mica", esPropio: true, puedeEditar: true, tieneTurnos: false, tieneMonitoreo: false };
const elsa: PersonaCompletar = { id: "elsa", nombre: "Elsa", esPropio: false, puedeEditar: true, tieneTurnos: false, tieneMonitoreo: false };
const ahora = new Date("2026-12-15T12:00:00.000Z");

describe("pendientesCompletar", () => {
  it("no se muestra antes de las 3 horas ni después de 14 días", () => {
    expect(pendientesCompletar({ onboardingCompletadoAt: FIN, ahora: new Date("2026-12-14T14:59:00.000Z"), personas: [yo] })).toBeNull();
    expect(pendientesCompletar({ onboardingCompletadoAt: FIN, ahora: new Date("2026-12-14T15:00:00.000Z"), personas: [yo] })).not.toBeNull();
    expect(pendientesCompletar({ onboardingCompletadoAt: FIN, ahora: new Date("2026-12-28T12:00:01.000Z"), personas: [yo] })).toBeNull();
  });
  it("una sola tarjeta con todas las personas, vos primero", () => {
    const r = pendientesCompletar({ onboardingCompletadoAt: FIN, ahora, personas: [elsa, yo] });
    expect(r?.turnos.map((p) => p.id)).toEqual(["yo", "elsa"]);
    expect(r?.mediciones.map((p) => p.id)).toEqual(["yo", "elsa"]);
  });
  it("quien ya tiene turno o monitoreo sale de esa fila; sin nada pendiente no hay tarjeta", () => {
    const r = pendientesCompletar({ onboardingCompletadoAt: FIN, ahora, personas: [{ ...yo, tieneTurnos: true }, elsa] });
    expect(r?.turnos.map((p) => p.id)).toEqual(["elsa"]);
    const listo = { tieneTurnos: true, tieneMonitoreo: true };
    expect(pendientesCompletar({ onboardingCompletadoAt: FIN, ahora, personas: [{ ...yo, ...listo }, { ...elsa, ...listo }] })).toBeNull();
  });
  it("no ofrece a quien solo se puede mirar, ni sin onboarding", () => {
    const r = pendientesCompletar({ onboardingCompletadoAt: FIN, ahora, personas: [yo, { ...elsa, puedeEditar: false }] });
    expect(r?.turnos.map((p) => p.id)).toEqual(["yo"]);
    expect(pendientesCompletar({ onboardingCompletadoAt: null, ahora, personas: [yo] })).toBeNull();
  });
});
