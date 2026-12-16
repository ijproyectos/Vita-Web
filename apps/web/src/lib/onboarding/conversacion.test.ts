import { describe, expect, it } from "vitest";
import {
  estadoDesdePerfil,
  estadoVacio,
  mezclarEstado,
  proximoPaso,
  separarNombresRemedios,
  leerRemediosDictados,
  leerRespuestaRemedios,
  accionAlDecirNo,
} from "./conversacion";

const HOY = "2026-11-06";

describe("proximoPaso / mezclarEstado", () => {
  it("recorre los pasos en orden y nunca repite uno contestado", () => {
    let e = estadoVacio();
    expect(proximoPaso(e)).toBe("nacimiento");
    e = mezclarEstado(e, { nacimiento: { tipo: "solo-edad", edad: 78 }, nacimientoRespondido: true });
    expect(proximoPaso(e)).toBe("condiciones");
    e = mezclarEstado(e, { condiciones: [] });
    expect(proximoPaso(e)).toBe("alergias");
    e = mezclarEstado(e, { alergias: ["Penicilina"] });
    expect(proximoPaso(e)).toBe("remedios");
    e = mezclarEstado(e, { remediosRespondido: true });
    // Turnos y mediciones no se preguntan en la charla: los remedios son lo último.
    expect(proximoPaso(e)).toBeNull();
  });
  it("una respuesta vacía no borra lo ya contestado", () => {
    let e = mezclarEstado(estadoVacio(), { nacimiento: { tipo: "fecha", fecha: "1950-03-12", edad: 76 }, nacimientoRespondido: true, condiciones: ["Diabetes"] });
    e = mezclarEstado(e, { nacimiento: { tipo: "nada" }, condiciones: [], alergias: undefined });
    expect(e.nacimiento).toMatchObject({ tipo: "fecha" });
    expect(e.condiciones).toEqual(["Diabetes"]);
    expect(e.alergias).toBeNull();
    expect(e.nacimientoRespondido).toBe(true);
  });
  it("una fecha completa reemplaza a una edad, pero no al revés", () => {
    let e = mezclarEstado(estadoVacio(), { nacimiento: { tipo: "solo-edad", edad: 76 } });
    e = mezclarEstado(e, { nacimiento: { tipo: "fecha", fecha: "1950-03-12", edad: 76 } });
    expect(e.nacimiento?.tipo).toBe("fecha");
    e = mezclarEstado(e, { nacimiento: { tipo: "solo-edad", edad: 70 } });
    expect(e.nacimiento?.tipo).toBe("fecha");
  });
  it("las listas se unen sin duplicados", () => {
    const e = mezclarEstado(mezclarEstado(estadoVacio(), { condiciones: ["Diabetes"] }), { condiciones: ["diabetes", "Hipertensión"] });
    expect(e.condiciones).toEqual(["Diabetes", "Hipertensión"]);
  });
});

describe("estadoDesdePerfil", () => {
  it("retoma sin repetir lo ya guardado", () => {
    const e = estadoDesdePerfil(
      { fecha_nacimiento: "1950-03-12", condiciones: [{ label: "Diabetes" }], alergias: [] },
      { tieneRemedios: true },
      HOY
    );
    expect(e.nacimiento).toMatchObject({ tipo: "fecha", edad: 76 });
    expect(proximoPaso(e)).toBe("alergias");
  });
  it("un rango declarado alcanza para no volver a preguntar la edad", () => {
    expect(estadoDesdePerfil({ edad_rango: "30-39" }, { tieneRemedios: false }, HOY).nacimientoRespondido).toBe(true);
  });
  it("perfil inexistente = todo por preguntar", () => {
    expect(proximoPaso(estadoDesdePerfil(null, { tieneRemedios: false }, HOY))).toBe("nacimiento");
  });
});

describe("remedios", () => {
  it("separa una lista", () => {
    expect(separarNombresRemedios("losartán, metformina y aspirina")).toEqual(["Losartán", "Metformina", "Aspirina"]);
    expect(separarNombresRemedios("Losartán, losartán")).toEqual(["Losartán"]);
  });
});

describe("leerRemediosDictados", () => {
  it("separa nombres y dosis de lo que se dicta", () => {
    expect(leerRemediosDictados("Tomo Losartán de 50 mg a la mañana y metformina")).toEqual([
      { nombre: "Losartán", dosis: "50 mg" },
      { nombre: "Metformina", dosis: "" },
    ]);
  });
  it("lista con comas, unidades dichas en palabras y sin repetidos", () => {
    expect(leerRemediosDictados("enalapril 10 miligramos, levotiroxina 75 mcg, Enalapril.")).toEqual([
      { nombre: "Enalapril", dosis: "10 mg" },
      { nombre: "Levotiroxina", dosis: "75 mcg" },
    ]);
  });
  it("también toma la vitamina D cada dos meses", () => {
    expect(leerRemediosDictados("también la vitamina D cada dos meses")).toEqual([{ nombre: "Vitamina D", dosis: "" }]);
  });
  it.each([
    ["Alplax 0.5 mg", "Alplax", "0,5 mg"],
    ["Alplax 0,5 mg.", "Alplax", "0,5 mg"],
    ["Alplax .5 mg", "Alplax", "0,5 mg"],
    ["Vitamina D 1.000 UI", "Vitamina D", "1000 ui"],
    ["Metformina 850", "Metformina", ""],
    ["Omega 3", "Omega 3", ""],
    ["Sí, tomo Losartán", "Losartán", ""],
  ])("lee %s", (texto, nombre, dosis) => {
    expect(leerRemediosDictados(texto)).toEqual([{ nombre, dosis }]);
  });
  it("la coma pegada a un nombre sigue separando", () => {
    expect(leerRemediosDictados("enalapril 0,5 mg,aspirina 100,losartán").map((r) => r.nombre)).toEqual(["Enalapril", "Aspirina", "Losartán"]);
  });
  it("las respuestas no son remedios", () => {
    for (const no of ["no", "No.", "ninguno", "Ninguna", "nada", "no, nada", "no tomo ninguno"]) {
      expect(leerRespuestaRemedios(no)).toBe("no");
      expect(leerRemediosDictados(no)).toEqual([]);
    }
    for (const si of ["sí", "Si", "dale", "sí, claro"]) expect(leerRespuestaRemedios(si)).toBe("si");
    expect(leerRespuestaRemedios("Losartán")).toBeNull();
    expect(leerRespuestaRemedios("no tomo aspirina")).toBeNull();
  });
  it.each([
    ["Levotiroxina 1.125 mg", "Levotiroxina", ""],
    ["Metformina 1.000 mg", "Metformina", "1000 mg"],
    ["Paracetamol 1.500 mg", "Paracetamol", "1500 mg"],
    ["Vitamina D 2.800 UI", "Vitamina D", "2800 ui"],
    ["Alplax 1/2 mg", "Alplax", ""],
    ["Alplax ½ mg", "Alplax", ""],
    ["Alplax 1/2 comprimido", "Alplax", ""],
    ["Valsartán 160/12.5 mg", "Valsartán", ""],
    ["Amoxidal 250 mg/5 ml", "Amoxidal", ""],
    ["Ibupirac 100 mg/ml", "Ibupirac", ""],
    ["Vitamina B 12", "Vitamina B 12", ""],
    ["Complejo B 12", "Complejo B 12", ""],
    ["Coenzima Q 10", "Coenzima Q 10", ""],
    ["Vitamina B 12 500 mcg", "Vitamina B 12", "500 mcg"],
    ["Vitamina D 1000", "Vitamina D", ""],
    ["no, solo Losartán", "Losartán", ""],
    ["No solo Losartán", "Losartán", ""],
    ["Sí, varios: Losartán", "Losartán", ""],
  ])("dosis y nombre de %s", (texto, nombre, dosis) => {
    expect(leerRemediosDictados(texto)).toEqual([{ nombre, dosis }]);
  });
  it.each([
    ["no tomo ninguno, gracias", "no"],
    ["nada por ahora", "no"],
    ["no sé", "no"],
    ["todavía no", "no"],
    ["sí tengo", "si"],
    ["Sí, varios", "si"],
  ])("«%s» no crea remedios", (texto, respuesta) => {
    expect(leerRespuestaRemedios(texto)).toBe(respuesta);
    expect(leerRemediosDictados(texto)).toEqual([]);
  });
  it("un \"no\" no cierra la tarjeta si hay dictados sin guardar", () => {
    expect(accionAlDecirNo(true, 2)).toBe("seguir-en-tarjeta");
    expect(accionAlDecirNo(true, 0)).toBe("cerrar-tarjeta");
    expect(accionAlDecirNo(false, 0)).toBe("sin-remedios");
  });
  it("texto vacío o solo números no da remedios", () => {
    expect(leerRemediosDictados("  ")).toEqual([]);
    expect(leerRemediosDictados("3")).toEqual([]);
  });
});
