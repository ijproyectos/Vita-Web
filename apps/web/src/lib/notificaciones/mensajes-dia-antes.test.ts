import { describe, expect, it } from "vitest";
import { payloadDosisDiaAntes } from "./mensajes";

describe("payloadDosisDiaAntes", () => {
  const base = {
    medicamentoId: "m1",
    nombre: "Vitamina D",
    dosis: "100000",
    unidad: "UI",
    conComida: null,
    notas: null,
    horaProgramada: "09:00:00",
    fechaAR: "2026-12-06",
  };
  it("avisa que mañana le toca, con hora, dosis y cada cuánto", () => {
    const p = payloadDosisDiaAntes({ ...base, cada: "Cada 2 meses" });
    expect(p.title).toBe("Mañana te toca tu Vitamina D");
    expect(p.body).toBe("A las 9:00 · 100000 UI · cada 2 meses");
    expect(p.actions).toBeUndefined();
    expect(p.datos).toEqual({ medicamentoId: "m1", fecha: "2026-12-06" });
  });
  it("sin dosis ni intervalo, solo la hora", () => {
    expect(payloadDosisDiaAntes({ ...base, dosis: null }).body).toBe("A las 9:00");
  });
});
