import { describe, expect, it } from "vitest";
import { usoDeSeleccion } from "./uso-app";

describe("usoDeSeleccion", () => {
  it("sin nada marcado no hay uso", () => expect(usoDeSeleccion([])).toBeNull());
  it("solo a mí", () => expect(usoDeSeleccion(["yo"])).toBe("yo"));
  it("solo familia", () => expect(usoDeSeleccion(["familia"])).toBe("cuido"));
  it("las dos, en cualquier orden", () => {
    expect(usoDeSeleccion(["yo", "familia"])).toBe("ambos");
    expect(usoDeSeleccion(["familia", "yo"])).toBe("ambos");
  });
});
