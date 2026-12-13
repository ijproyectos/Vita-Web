import { describe, expect, it } from "vitest";
import { armarLineas, esPdfProtegido, hayTextoSuficiente, unirPaginas } from "./texto-pdf-logica";

const bytes = (s: string) => new Uint8Array(Buffer.from(s, "latin1"));

describe("esPdfProtegido", () => {
  it("detecta la marca /Encrypt del trailer", () => {
    expect(esPdfProtegido(bytes("%PDF-1.4\n...trailer<</Encrypt 37 0 R/ID [<ab>]>>"))).toBe(true);
  });
  it("un PDF común no está protegido", () => {
    expect(esPdfProtegido(bytes("%PDF-1.7\n...trailer<</Root 1 0 R>>"))).toBe(false);
  });
  it("respeta el recorte de un buffer más grande", () => {
    const grande = Buffer.from("/Encrypt%PDF-1.7 sin marca", "latin1");
    expect(esPdfProtegido(new Uint8Array(grande.buffer, grande.byteOffset + 8, grande.length - 8))).toBe(false);
  });
});

describe("armarLineas", () => {
  it("junta una fila de laboratorio aunque las piezas lleguen desordenadas", () => {
    const lineas = armarLineas([
      { texto: "g/dL", x: 300, y: 500 },
      { texto: "Hemoglobina", x: 50, y: 500.8 },
      { texto: "11,7-14,9", x: 400, y: 499.5 },
      { texto: "15,2", x: 200, y: 500 },
      { texto: "Hemograma", x: 50, y: 520 },
    ]);
    expect(lineas).toEqual(["Hemograma", "Hemoglobina  15,2  g/dL  11,7-14,9"]);
  });
  it("ignora piezas vacías", () => {
    expect(armarLineas([{ texto: "  ", x: 0, y: 1 }, { texto: "Hola", x: 0, y: 1 }])).toEqual(["Hola"]);
  });
});

describe("unirPaginas", () => {
  it("saca el membrete repetido de las páginas siguientes", () => {
    const texto = unirPaginas([
      ["Laboratorio X", "Paciente: Ana", "Glucemia  90"],
      ["Laboratorio X", "Paciente: Ana", "Colesterol  187"],
    ]);
    expect(texto).toBe(
      "--- Página 1 ---\nLaboratorio X\nPaciente: Ana\nGlucemia  90\n\n--- Página 2 ---\nColesterol  187"
    );
  });
  it("con una sola página no saca nada", () => {
    expect(unirPaginas([["A", "B"]])).toBe("--- Página 1 ---\nA\nB");
  });
});

describe("hayTextoSuficiente", () => {
  it("un escaneado (solo marcas de página) no alcanza", () => {
    expect(hayTextoSuficiente("--- Página 1 ---\n\n--- Página 2 ---\n")).toBe(false);
  });
  it("un laboratorio con texto alcanza", () => {
    expect(hayTextoSuficiente("--- Página 1 ---\nHemoglobina 15,2 g/dL 11,7-14,9\nColesterol 187 mg/dL")).toBe(true);
  });
});
