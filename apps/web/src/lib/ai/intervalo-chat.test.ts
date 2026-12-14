import { describe, expect, it } from "vitest";
import { intervaloDelModelo, intervaloParaModelo } from "./intervalo-chat";

describe("intervaloDelModelo", () => {
  it("sin datos de intervalo = null (todo sigue como siempre)", () => {
    expect(intervaloDelModelo({ name: "Enalapril" })).toBeNull();
  });
  it("cada 2 meses desde una fecha", () => {
    expect(intervaloDelModelo({ every_amount: 2, every_unit: "months", first_date: "2026-12-15" })).toEqual({
      intervalo: { cantidad: 2, unidad: "meses", desde: "2026-12-15" },
    });
  });
  it("sin fecha pide preguntar, no la inventa", () => {
    const r = intervaloDelModelo({ every_amount: 2, every_unit: "months" });
    expect(r && "error" in r && r.error).toContain("preguntale");
  });
  it("datos raros se rechazan", () => {
    for (const malo of [
      { every_amount: 0, every_unit: "months", first_date: "2026-12-15" },
      { every_amount: 2, every_unit: "years", first_date: "2026-12-15" },
      { every_amount: 2, every_unit: "months", first_date: "15/12/2026" },
      { every_amount: 2.5, every_unit: "weeks", first_date: "2026-12-15" },
    ]) {
      const r = intervaloDelModelo(malo);
      expect(r && "error" in r).toBe(true);
    }
  });
});

describe("intervaloParaModelo", () => {
  it("dice cada cuánto y la próxima fecha calculada por la app", () => {
    const m = { fecha_inicio: "2026-03-15", intervalo_cantidad: 2, intervalo_unidad: "meses" };
    expect(intervaloParaModelo(m, "2026-06-01")).toEqual({ every: "Cada 2 meses", next_date: "2026-07-15" });
    expect(intervaloParaModelo({ dias_recurrentes: [] }, "2026-06-01")).toBeNull();
  });
});
