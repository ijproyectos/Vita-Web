import { describe, expect, it } from "vitest";
import { esHuellaValida, nombreBase, normalizarNombreEstudio, pareceElMismo } from "./duplicados-logica";

describe("normalizarNombreEstudio", () => {
  it("iguala tildes, mayúsculas y espacios", () => {
    expect(normalizarNombreEstudio("  Análisis de  Sangre ")).toBe(normalizarNombreEstudio("analisis de sangre"));
  });
  it("vacío para null", () => {
    expect(normalizarNombreEstudio(null)).toBe("");
  });
  it("distingue estudios distintos", () => {
    expect(normalizarNombreEstudio("Hemograma")).not.toBe(normalizarNombreEstudio("Orina completa"));
  });
});

describe("esHuellaValida", () => {
  it("acepta 64 hex en minúscula y rechaza lo demás", () => {
    expect(esHuellaValida("a".repeat(64))).toBe(true);
    expect(esHuellaValida("A".repeat(64))).toBe(false);
    expect(esHuellaValida("a".repeat(63))).toBe(false);
    expect(esHuellaValida("x' or 1=1")).toBe(false);
  });
});

describe("pareceElMismo", () => {
  // Nombres reales que la IA le dio al mismo PDF en tres lecturas.
  const a = "Análisis de sangre completo (hemograma, bioquímica, hepatograma, lipidograma, ionograma, serologías)";
  const b = "Análisis de sangre completo";
  const c = "Análisis de sangre completo (hemograma, bioquímica, hepatograma, ionograma, serologías)";

  it("mismo nombre base aunque cambie lo de los paréntesis", () => {
    expect(nombreBase(a)).toBe("analisis de sangre completo");
    expect(pareceElMismo({ nombre: a, valores: [] }, { nombre: b, valores: [] })).toBe(true);
    expect(pareceElMismo({ nombre: c, valores: [] }, { nombre: a, valores: [] })).toBe(true);
  });

  it("nombres distintos pero la mitad de los resultados iguales", () => {
    expect(
      pareceElMismo(
        { nombre: "Laboratorio", valores: ["Hemoglobina", "Glucemia", "Colesterol total", "Urea"] },
        { nombre: "Análisis de sangre", valores: ["hemoglobina", "glucemia", "TSH"] }
      )
    ).toBe(true);
  });

  it("estudios distintos del mismo día no se confunden", () => {
    expect(
      pareceElMismo(
        { nombre: "Radiografía de tórax", valores: [] },
        { nombre: "Análisis de sangre completo", valores: ["Hemoglobina"] }
      )
    ).toBe(false);
    expect(
      pareceElMismo(
        { nombre: "Orina completa", valores: ["pH", "Densidad", "Proteínas"] },
        { nombre: "Hemograma", valores: ["Hemoglobina", "Leucocitos", "Plaquetas"] }
      )
    ).toBe(false);
  });
});
