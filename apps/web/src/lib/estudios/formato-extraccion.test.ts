import { describe, expect, it } from "vitest";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { aDatosExtraidos, EstudioCortoSchema, TOPE_RESPUESTA_ESTUDIO } from "./formato-extraccion";

describe("aDatosExtraidos", () => {
  it("completa lo omitido con null y deja el formato de siempre", () => {
    const datos = aDatosExtraidos({
      resumen: "Laboratorio de rutina.",
      valores: [{ nombre: "Hemoglobina", valor: "15,2", unidad: "g/dL", min: 11.7, max: 14.9, estado: "alto" }],
    });
    expect(datos).toEqual({
      tipo: null,
      fecha: null,
      resumen: "Laboratorio de rutina.",
      lugar: null,
      medicos: [],
      valores: [
        {
          nombre: "Hemoglobina",
          valor: "15,2",
          unidad: "g/dL",
          rango_min: 11.7,
          rango_max: 14.9,
          rango_texto: null,
          estado: "alto",
        },
      ],
    });
  });

  it("sin estado y con rango impreso es normal", () => {
    const [v] = aDatosExtraidos({ resumen: "", valores: [{ nombre: "TGO", valor: "14", max: 32 }] }).valores;
    expect(v.estado).toBe("normal");
    expect(v.rango_min).toBeNull();
    expect(v.rango_max).toBe(32);
  });

  it("un rango en texto también cuenta como rango", () => {
    const [v] = aDatosExtraidos({
      resumen: "",
      valores: [{ nombre: "VDRL", valor: "No reactivo", rango: "No reactivo" }],
    }).valores;
    expect(v).toMatchObject({ rango_texto: "No reactivo", estado: "normal", unidad: null });
  });

  it("acepta el estado con mayúsculas y descarta uno desconocido", () => {
    const valores = aDatosExtraidos({
      resumen: "",
      valores: [
        { nombre: "A", valor: "1", max: 0.5, estado: " Alto " },
        { nombre: "B", valor: "1", max: 5, estado: "elevado" },
      ],
    }).valores;
    expect(valores.map((v) => v.estado)).toEqual(["alto", "normal"]);
  });

  it("sin rango impreso no inventa un estado", () => {
    const [v] = aDatosExtraidos({ resumen: "", valores: [{ nombre: "Peso", valor: "70" }] }).valores;
    expect(v.estado).toBeNull();
  });

  it("conserva tipo y fecha cuando vienen", () => {
    const datos = aDatosExtraidos({ tipo: "Laboratorio", fecha: "2026-07-30", resumen: "", valores: [] });
    expect(datos).toMatchObject({ tipo: "Laboratorio", fecha: "2026-07-30" });
  });
});

describe("EstudioCortoSchema", () => {
  it("lo que se manda a Anthropic: solo lo obligatorio en required y sin campos dobles (tipo o null)", () => {
    const schema = JSON.stringify(zodOutputFormat(EstudioCortoSchema).schema);
    type Obj = { required: string[]; properties: Record<string, { description?: string }> };
    const json = JSON.parse(schema) as Obj & {
      properties: { valores: { items: Obj | { $ref: string } } };
      $defs?: Record<string, Obj>;
    };
    const items = json.properties.valores.items;
    const valor = "$ref" in items ? json.$defs![items.$ref.split("/").pop()!] : items;
    expect(json.required).toEqual(["resumen", "valores"]);
    expect(valor.required).toEqual(["nombre", "valor"]);
    // Las instrucciones de los campos opcionales tienen que llegar (con .optional() antes de .describe() se pierden).
    expect(valor.properties.min.description).toContain("IMPRESO");
    expect(valor.properties.estado.description).toContain("'alto' o 'bajo'");
    expect(schema).not.toContain('"null"');
    expect(schema).not.toContain("anyOf");
  });

  it("el tope de respuesta de estudios es 3800", () => {
    expect(TOPE_RESPUESTA_ESTUDIO).toBe(3800);
  });
});

describe("médicos y lugar", () => {
  it("pasa los médicos con matrícula o sin ella, y el lugar", () => {
    const datos = aDatosExtraidos({
      resumen: "x",
      valores: [],
      lugar: "Lab Hidalgo",
      medicos: [{ nombre: "Dra. Ana Pérez", matricula: "MN 123456" }, { nombre: "Dr. Luis Gómez" }],
    });
    expect(datos.lugar).toBe("Lab Hidalgo");
    expect(datos.medicos).toEqual([
      { nombre: "Dra. Ana Pérez", matricula: "MN 123456" },
      { nombre: "Dr. Luis Gómez", matricula: null },
    ]);
  });
});
