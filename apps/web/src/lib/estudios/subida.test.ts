import { describe, expect, it } from "vitest";
import {
  agruparPorSubida,
  fechaCompleta,
  fechaCortaConAnio,
  fechaDeEstudioAMostrar,
  fechaDeSubida,
  hrefEstudios,
  leerPeriodo,
  nombreDeMes,
  periodosDeSubida,
} from "./subida";

const estudio = (id: string, created_at: string, fecha: string | null = null) => ({ id, created_at, fecha });

// Argentina es UTC-3: 02:30Z del 1 de enero todavía es 31 de diciembre allá.
const finDeAnio = estudio("fin", "2027-01-01T02:30:00+00:00");
const anioNuevo = estudio("nuevo", "2027-01-01T03:00:00+00:00");
const diciembreTemprano = estudio("temprano", "2026-12-03T12:00:00.123456+00:00");
const diciembreTarde = estudio("tarde", "2026-12-03T22:00:00+00:00");
const marzo = estudio("marzo", "2026-03-10T15:00:00+00:00");
const todos = [marzo, diciembreTemprano, anioNuevo, finDeAnio, diciembreTarde];

const SIN_FILTRO = { anio: null, mes: null };

describe("fechaDeSubida", () => {
  it("usa el día de Argentina, no el UTC", () => {
    expect(fechaDeSubida("2026-12-04T01:00:00+00:00")).toBe("2026-12-03");
    expect(fechaDeSubida("2026-12-04T03:00:00+00:00")).toBe("2026-12-04");
  });
  it("cambia de año según Argentina", () => {
    expect(fechaDeSubida(finDeAnio.created_at)).toBe("2026-12-31");
    expect(fechaDeSubida(anioNuevo.created_at)).toBe("2027-01-01");
  });
});

describe("formatos", () => {
  it("fecha completa con año", () => {
    expect(fechaCompleta("2026-12-03")).toBe("3 de diciembre de 2026");
  });
  it("fecha corta con año", () => {
    expect(fechaCortaConAnio("2025-04-06")).toBe("06 abr 2025");
  });
  it("nombre de mes", () => {
    expect(nombreDeMes("01")).toBe("Enero");
    expect(nombreDeMes("12")).toBe("Diciembre");
  });
});

describe("periodosDeSubida", () => {
  it("solo años y meses con estudios, de más nuevo a más viejo", () => {
    expect(periodosDeSubida(todos)).toEqual([
      { anio: "2027", meses: ["01"] },
      { anio: "2026", meses: ["12", "03"] },
    ]);
  });
  it("sin estudios no hay períodos", () => {
    expect(periodosDeSubida([])).toEqual([]);
  });
  it("ignora la fecha del estudio", () => {
    expect(periodosDeSubida([estudio("x", marzo.created_at, "2019-01-01")])).toEqual([{ anio: "2026", meses: ["03"] }]);
  });
});

describe("leerPeriodo", () => {
  const periodos = periodosDeSubida(todos);

  it("año y mes válidos", () => {
    expect(leerPeriodo(periodos, { anio: "2026", mes: "03" })).toEqual({ anio: "2026", mes: "03" });
  });
  it("solo año", () => {
    expect(leerPeriodo(periodos, { anio: "2027" })).toEqual({ anio: "2027", mes: null });
  });
  it("año sin estudios o basura: sin filtro, aunque venga un mes", () => {
    for (const anio of ["2019", "abc", "", "2026 "]) {
      expect(leerPeriodo(periodos, { anio, mes: "03" })).toEqual(SIN_FILTRO);
    }
  });
  it("mes sin año se ignora", () => {
    expect(leerPeriodo(periodos, { mes: "03" })).toEqual(SIN_FILTRO);
  });
  it("mes que no existe en ese año se ignora y queda el año", () => {
    for (const mes of ["03", "13", "3", "x"]) {
      expect(leerPeriodo(periodos, { anio: "2027", mes })).toEqual({ anio: "2027", mes: null });
    }
  });
  it("parámetro repetido: vale el primero", () => {
    expect(leerPeriodo(periodos, { anio: ["2026", "2027"], mes: ["12", "03"] })).toEqual({ anio: "2026", mes: "12" });
    expect(leerPeriodo(periodos, { anio: [] })).toEqual(SIN_FILTRO);
  });
});

describe("agruparPorSubida", () => {
  const resumen = (grupos: ReturnType<typeof agruparPorSubida<(typeof todos)[number]>>) =>
    grupos.map((g) => [g.titulo, g.estudios.map((e) => e.id)]);

  it("agrupa por día de subida en Argentina, más nuevo primero", () => {
    expect(resumen(agruparPorSubida(todos, SIN_FILTRO))).toEqual([
      ["1 de enero de 2027", ["nuevo"]],
      ["31 de diciembre de 2026", ["fin"]],
      ["3 de diciembre de 2026", ["tarde", "temprano"]],
      ["10 de marzo de 2026", ["marzo"]],
    ]);
  });
  it("filtra por año", () => {
    expect(agruparPorSubida(todos, { anio: "2026", mes: null }).map((g) => g.fecha)).toEqual([
      "2026-12-31",
      "2026-12-03",
      "2026-03-10",
    ]);
  });
  it("filtra por año y mes", () => {
    expect(agruparPorSubida(todos, { anio: "2026", mes: "12" }).map((g) => g.fecha)).toEqual(["2026-12-31", "2026-12-03"]);
  });
  it("no modifica la lista original", () => {
    const copia = [...todos];
    agruparPorSubida(todos, SIN_FILTRO);
    expect(todos).toEqual(copia);
  });
});

describe("fechaDeEstudioAMostrar", () => {
  it("con año cuando difiere del día de subida", () => {
    expect(fechaDeEstudioAMostrar(estudio("a", marzo.created_at, "2025-11-02"))).toBe("02 nov 2025");
  });
  it("nada si no hay fecha o coincide con la subida en Argentina", () => {
    expect(fechaDeEstudioAMostrar(marzo)).toBeNull();
    expect(fechaDeEstudioAMostrar(estudio("b", finDeAnio.created_at, "2026-12-31"))).toBeNull();
  });
});

describe("hrefEstudios", () => {
  it("arma el enlace de cada filtro", () => {
    expect(hrefEstudios(SIN_FILTRO)).toBe("/app/mi-salud?f=estudio");
    expect(hrefEstudios({ anio: "2026", mes: null })).toBe("/app/mi-salud?f=estudio&anio=2026");
    expect(hrefEstudios({ anio: "2026", mes: "03" })).toBe("/app/mi-salud?f=estudio&anio=2026&mes=03");
  });
});
