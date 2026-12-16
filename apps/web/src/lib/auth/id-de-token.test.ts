import { describe, expect, it } from "vitest";
import { idDeToken } from "./id-de-token";

const token = (carga: unknown) => `x.${Buffer.from(JSON.stringify(carga)).toString("base64url")}.y`;

describe("idDeToken", () => {
  it("devuelve el sub", () => {
    expect(idDeToken(token({ sub: "u1" }))).toBe("u1");
  });

  it.each([null, undefined, "", "sin-puntos", "x.%%%.y", token(null), token({}), token({ sub: 1 })])("devuelve null para %s", (valor) => {
    expect(idDeToken(valor)).toBeNull();
  });
});
