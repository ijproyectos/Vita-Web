import { describe, expect, it } from "vitest";
import { diaSemanaDeFecha, esEspaciado, intervaloDe, normalizarIntervalo, proximaFecha, resumenIntervalo, textoIntervalo, textoIntervaloDesde, tocaEnFecha, tomasPorDia } from "./frecuencia";

const cada = (cantidad: number, unidad: string, desde: string, extra: object = {}) => ({
  dias_recurrentes: [],
  fecha_inicio: desde,
  intervalo_cantidad: cantidad,
  intervalo_unidad: unidad,
  ...extra,
});

describe("tocaEnFecha por días de la semana (como siempre)", () => {
  it("sin días = todos los días", () => {
    expect(tocaEnFecha({ dias_recurrentes: [] }, "2026-12-05")).toBe(true);
  });
  it("solo los días elegidos", () => {
    // 2026-12-05 es sábado.
    expect(diaSemanaDeFecha("2026-12-05")).toBe("sabado");
    expect(tocaEnFecha({ dias_recurrentes: ["lunes", "sabado"] }, "2026-12-05")).toBe(true);
    expect(tocaEnFecha({ dias_recurrentes: ["lunes"] }, "2026-12-05")).toBe(false);
  });
  it("respeta la fecha de fin (inclusive)", () => {
    expect(tocaEnFecha({ dias_recurrentes: [], fecha_fin: "2026-12-05" }, "2026-12-05")).toBe(true);
    expect(tocaEnFecha({ dias_recurrentes: [], fecha_fin: "2026-12-04" }, "2026-12-05")).toBe(false);
  });
  it("sin la migración (columnas ausentes) sigue por días de la semana", () => {
    expect(tocaEnFecha({ dias_recurrentes: [] }, "2026-01-01")).toBe(true);
  });
});

describe("tocaEnFecha cada cierto tiempo", () => {
  it("cada 2 meses desde el 15/03", () => {
    const m = cada(2, "meses", "2026-03-15");
    expect(tocaEnFecha(m, "2026-03-15")).toBe(true);
    expect(tocaEnFecha(m, "2026-04-15")).toBe(false);
    expect(tocaEnFecha(m, "2026-05-15")).toBe(true);
    expect(tocaEnFecha(m, "2026-05-16")).toBe(false);
    expect(tocaEnFecha(m, "2027-01-15")).toBe(true);
  });
  it("antes de la fecha de inicio no toca", () => {
    expect(tocaEnFecha(cada(1, "meses", "2026-03-15"), "2026-02-15")).toBe(false);
  });
  it("el 31 en un mes más corto cae el último día", () => {
    const m = cada(1, "meses", "2026-01-31");
    expect(tocaEnFecha(m, "2026-02-28")).toBe(true);
    expect(tocaEnFecha(m, "2026-04-30")).toBe(true);
    expect(tocaEnFecha(m, "2026-04-29")).toBe(false);
    expect(tocaEnFecha(m, "2026-05-31")).toBe(true);
  });
  it("29 de febrero en año bisiesto y no bisiesto", () => {
    const m = cada(12, "meses", "2028-02-29");
    expect(tocaEnFecha(m, "2029-02-28")).toBe(true);
    expect(tocaEnFecha(m, "2032-02-29")).toBe(true);
    expect(tocaEnFecha(m, "2032-02-28")).toBe(false);
  });
  it("cada 3 días y cada 2 semanas", () => {
    expect(tocaEnFecha(cada(3, "dias", "2026-12-01"), "2026-12-07")).toBe(true);
    expect(tocaEnFecha(cada(3, "dias", "2026-12-01"), "2026-12-08")).toBe(false);
    expect(tocaEnFecha(cada(2, "semanas", "2026-12-01"), "2026-12-15")).toBe(true);
    expect(tocaEnFecha(cada(2, "semanas", "2026-12-01"), "2026-12-08")).toBe(false);
  });
  it("cruza el cambio de año en días", () => {
    expect(tocaEnFecha(cada(10, "dias", "2026-12-25"), "2027-01-04")).toBe(true);
  });
  it("con intervalo, los días de la semana no cuentan", () => {
    expect(tocaEnFecha(cada(1, "meses", "2026-03-15", { dias_recurrentes: ["lunes"] }), "2026-04-15")).toBe(true);
  });
  it("la fecha de fin también corta el intervalo", () => {
    expect(tocaEnFecha(cada(1, "meses", "2026-03-15", { fecha_fin: "2026-04-01" }), "2026-04-15")).toBe(false);
  });
});

describe("intervaloDe", () => {
  it("dato incompleto o raro = sin intervalo (vuelve a días de la semana)", () => {
    expect(intervaloDe(cada(0, "meses", "2026-03-15"))).toBeNull();
    expect(intervaloDe(cada(1.5, "meses", "2026-03-15"))).toBeNull();
    expect(intervaloDe(cada(2, "años", "2026-03-15"))).toBeNull();
    expect(intervaloDe({ intervalo_cantidad: 2, intervalo_unidad: "meses" })).toBeNull();
    expect(intervaloDe(cada(2, "meses", "2026-03-15T00:00:00"))).toEqual({ cantidad: 2, unidad: "meses", desde: "2026-03-15" });
  });
});

describe("proximaFecha", () => {
  it("la próxima toma desde hoy", () => {
    expect(proximaFecha(cada(2, "meses", "2026-03-15"), "2026-06-01")).toBe("2026-07-15");
    expect(proximaFecha(cada(2, "meses", "2026-03-15"), "2026-07-15")).toBe("2026-07-15");
  });
  it("null si termina antes", () => {
    expect(proximaFecha(cada(2, "meses", "2026-03-15", { fecha_fin: "2026-06-30" }), "2026-06-01")).toBeNull();
  });
});

describe("tomasPorDia y textoIntervalo", () => {
  it("promedio de tomas por día", () => {
    expect(tomasPorDia({ dias_recurrentes: [] })).toBe(1);
    expect(tomasPorDia({ dias_recurrentes: ["lunes"] })).toBeCloseTo(1 / 7);
    expect(tomasPorDia(cada(2, "semanas", "2026-01-01"))).toBeCloseTo(1 / 14);
    expect(tomasPorDia(cada(2, "meses", "2026-01-01"))).toBeCloseTo(1 / 60.88);
  });
  it("texto para mostrar", () => {
    expect(textoIntervalo(cada(2, "meses", "2026-01-01"))).toBe("Cada 2 meses");
    expect(textoIntervalo(cada(1, "semanas", "2026-01-01"))).toBe("Cada semana");
    expect(textoIntervalo({ dias_recurrentes: [] })).toBeNull();
  });
});

describe("normalizarIntervalo", () => {
  it("acepta lo válido (también la cantidad como texto del formulario)", () => {
    expect(normalizarIntervalo({ cantidad: "2", unidad: "meses", desde: "2026-03-15" })).toEqual({ cantidad: 2, unidad: "meses", desde: "2026-03-15" });
  });
  it("rechaza lo raro", () => {
    expect(normalizarIntervalo(null)).toBeNull();
    expect(normalizarIntervalo({ cantidad: 0, unidad: "meses", desde: "2026-03-15" })).toBeNull();
    expect(normalizarIntervalo({ cantidad: 366, unidad: "dias", desde: "2026-03-15" })).toBeNull();
    expect(normalizarIntervalo({ cantidad: 2, unidad: "años", desde: "2026-03-15" })).toBeNull();
    expect(normalizarIntervalo({ cantidad: 2, unidad: "meses", desde: "2026-02-30" })).toBeNull();
    expect(normalizarIntervalo({ cantidad: 2, unidad: "meses", desde: "" })).toBeNull();
  });
  it("texto con el desde", () => {
    expect(textoIntervaloDesde({ cantidad: 2, unidad: "meses", desde: "2026-03-15" })).toBe("Cada 2 meses desde el 15/03");
  });
});

describe("resumenIntervalo", () => {
  const m = { dias_recurrentes: [], fecha_inicio: "2026-03-15", intervalo_cantidad: 2, intervalo_unidad: "meses" };
  it("dice cada cuánto y la próxima", () => {
    expect(resumenIntervalo(m, "2026-06-01")).toBe("Cada 2 meses · próxima: 15 jul");
    expect(resumenIntervalo(m, "2026-07-15")).toBe("Cada 2 meses · próxima: hoy");
    expect(resumenIntervalo(m, "2026-07-14")).toBe("Cada 2 meses · próxima: mañana");
    expect(resumenIntervalo(m, "2026-12-01")).toBe("Cada 2 meses · próxima: 15 ene 2027");
    expect(resumenIntervalo({ dias_recurrentes: [] }, "2026-06-01")).toBeNull();
  });
});

describe("esEspaciado (más de 10 días)", () => {
  const iv = (cantidad: number, unidad: string) => ({ fecha_inicio: "2026-01-01", intervalo_cantidad: cantidad, intervalo_unidad: unidad });
  it("cuenta solo más de 10 días", () => {
    expect(esEspaciado(iv(10, "dias"))).toBe(false);
    expect(esEspaciado(iv(11, "dias"))).toBe(true);
    expect(esEspaciado(iv(1, "semanas"))).toBe(false);
    expect(esEspaciado(iv(2, "semanas"))).toBe(true);
    expect(esEspaciado(iv(1, "meses"))).toBe(true);
    expect(esEspaciado({ dias_recurrentes: ["lunes"] })).toBe(false);
  });
});
