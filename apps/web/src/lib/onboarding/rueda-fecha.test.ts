import { describe, expect, it } from "vitest";
import { aniosRueda, anioInicialRueda, diasDelMes, nombreEscrito, textoFechaElegida } from "./rueda-fecha";

describe("diasDelMes", () => {
  it("meses de 30 y 31", () => {
    expect(diasDelMes(2025, 1)).toBe(31);
    expect(diasDelMes(2025, 4)).toBe(30);
  });
  it("febrero según bisiesto", () => {
    expect(diasDelMes(2024, 2)).toBe(29);
    expect(diasDelMes(2025, 2)).toBe(28);
    expect(diasDelMes(1900, 2)).toBe(28);
  });
});

describe("aniosRueda", () => {
  it("de menor a mayor hasta el actual, 111 años", () => {
    const a = aniosRueda(2026);
    expect(a[0]).toBe(1916);
    expect(a.at(-1)).toBe(2026);
  });
});

describe("anioInicialRueda", () => {
  it("usa el año sabido, después la edad, después uno probable", () => {
    expect(anioInicialRueda({ anio: 1950, edad: 80, anioActual: 2026, esOtraPersona: true })).toBe(1950);
    expect(anioInicialRueda({ anio: null, edad: 80, anioActual: 2026, esOtraPersona: true })).toBe(1946);
    expect(anioInicialRueda({ anio: null, edad: null, anioActual: 2026, esOtraPersona: true })).toBe(1951);
    expect(anioInicialRueda({ anio: null, edad: null, anioActual: 2026, esOtraPersona: false })).toBe(1981);
  });
});

describe("textoFechaElegida", () => {
  it("en palabras", () => expect(textoFechaElegida(12, 3, 1950)).toBe("12 de marzo de 1950"));
});

describe("nombreEscrito", () => {
  it("nombre solo, con mayúscula", () => expect(nombreEscrito("elsa gómez")).toBe("Elsa Gómez"));
  it("saca 'se llama' y 'mi mamá se llama'", () => {
    expect(nombreEscrito("se llama Elsa")).toBe("Elsa");
    expect(nombreEscrito("Mi mamá se llama Elsa")).toBe("Elsa");
    expect(nombreEscrito("es Juan")).toBe("Juan");
  });
  it("corta antes de la fecha o la edad", () => {
    expect(nombreEscrito("Elsa, 12/3/1950")).toBe("Elsa");
    expect(nombreEscrito("Elsa 75 años")).toBe("Elsa");
    expect(nombreEscrito("Elsa y nació en 1950")).toBe("Elsa");
  });
  it("vacío si no hay nombre", () => {
    expect(nombreEscrito("  ")).toBe("");
    expect(nombreEscrito("12/3/1950")).toBe("");
  });
});
