import { describe, expect, it } from "vitest";
import {
  esPlanVitaPlus,
  fechaLarga,
  formatoPesos,
  PLAN_VITA_PLUS,
  textoPrecioMensual,
} from "./planes";

describe("precio de vita+", () => {
  it("es un solo plan mensual de $ 8.990", () => {
    expect(PLAN_VITA_PLUS).toMatchObject({ meses: 1, pesos: 8990 });
    expect(textoPrecioMensual()).toBe("$ 8.990 por mes");
  });

  it("todavía reconoce el plan de una suscripción anterior", () => {
    expect(esPlanVitaPlus("anual")).toBe(true);
    expect(esPlanVitaPlus("mensual")).toBe(true);
    expect(esPlanVitaPlus("gratis")).toBe(false);
    expect(esPlanVitaPlus(undefined)).toBe(false);
  });
});

describe("formatos", () => {
  it("pesos con puntos de mil", () => {
    expect(formatoPesos(8990)).toBe("$ 8.990");
    expect(formatoPesos(950)).toBe("$ 950");
    expect(formatoPesos(1234567)).toBe("$ 1.234.567");
  });

  it("fecha larga en hora argentina", () => {
    expect(fechaLarga("2026-11-12T12:00:00.000Z")).toBe("12 de noviembre de 2026");
    // 01:00 UTC del 13 sigue siendo 12 en Argentina (UTC-3).
    expect(fechaLarga("2026-11-13T01:00:00.000Z")).toBe("12 de noviembre de 2026");
    expect(fechaLarga("no-es-fecha")).toBe("");
  });
});

describe("motivos de baja", () => {
  it("solo acepta las claves del CHECK de la migración 059", async () => {
    const { readFileSync } = await import("node:fs");
    const { esMotivoBaja, MOTIVOS_BAJA } = await import("./planes");
    const sql = readFileSync(new URL("../../../../../supabase/migrations/059_vita_plus_motivos_baja.sql", import.meta.url), "utf8");
    for (const m of MOTIVOS_BAJA) {
      expect(esMotivoBaja(m.clave)).toBe(true);
      expect(sql).toContain(`'${m.clave}'`);
    }
    for (const v of ["Es caro", "", null, undefined, 3, "borrar"]) expect(esMotivoBaja(v)).toBe(false);
  });
});
