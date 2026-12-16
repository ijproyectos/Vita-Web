import { describe, expect, it, vi } from "vitest";
// `nucleo.ts` importa `server-only`; la lógica bajo prueba es pura.
vi.mock("server-only", () => ({}));

import { contadorDeHoy, estadoDeToma, filasTomas, type TomaEntrada } from "./estado-toma";

const t = (id: string, hora: string, tomado = false): TomaEntrada => ({ id, nombre: id, dosis: "50 mg", hora, tomado });

describe("estadoDeToma", () => {
  it("tomada gana siempre, incluso antes de hora", () => {
    expect(estadoDeToma(true, "21:00", "08:00")).toBe("tomada");
  });
  it("sin confirmar si ya pasó la hora", () => {
    expect(estadoDeToma(false, "08:00", "09:30")).toBe("sin-confirmar");
  });
  it("sin confirmar justo a la hora", () => {
    expect(estadoDeToma(false, "08:00", "08:00")).toBe("sin-confirmar");
  });
  it("no la tomó no es sin confirmar, aunque haya pasado la hora", () => {
    expect(estadoDeToma(false, "08:00", "09:30", true)).toBe("omitida");
  });
  it("tomada gana sobre no la tomó", () => {
    expect(estadoDeToma(true, "08:00", "09:30", true)).toBe("tomada");
  });
  it("más tarde si todavía no llegó", () => {
    expect(estadoDeToma(false, "21:00", "17:00")).toBe("mas-tarde");
  });
});

describe("filasTomas", () => {
  it("ordena por hora y pone primero lo de ayer, siempre sin confirmar", () => {
    const filas = filasTomas([t("b", "21:00"), t("a", "08:00", true)], [t("z", "22:00")], "17:00");
    expect(filas.map((f) => [f.id, f.estado, f.deAyer])).toEqual([
      ["z", "sin-confirmar", true],
      ["a", "tomada", false],
      ["b", "mas-tarde", false],
    ]);
  });
  it("marca como omitida la de hoy con No la tomó y no la cuenta como tomada", () => {
    const filas = filasTomas([{ ...t("a", "08:00"), omitida: true }, t("b", "09:00", true)], [], "17:00");
    expect(filas.map((f) => f.estado)).toEqual(["omitida", "tomada"]);
    expect(contadorDeHoy(filas)).toEqual({ tomadas: 1, total: 2 });
  });
  it("sin tomas devuelve vacío", () => {
    expect(filasTomas([], [], "10:00")).toEqual([]);
  });
});

describe("contadorDeHoy", () => {
  it("cuenta solo hoy: 2 de 2 más una de ayer da 2 de 2", () => {
    const filas = filasTomas([t("a", "08:00", true), t("b", "09:00", true)], [t("z", "22:00")], "17:00");
    expect(contadorDeHoy(filas)).toEqual({ tomadas: 2, total: 2 });
  });
  it("solo ayer: sin contador", () => {
    expect(contadorDeHoy(filasTomas([], [t("z", "22:00")], "00:10"))).toBeNull();
  });
});

describe("tomas anteriores a cargar el remedio", () => {
  // Cargado el 16/12 a las 10:00 (hora AR).
  const alta = "2026-12-16T13:00:00Z";
  const toma = (hora: string, tomado = false) => ({ id: hora, nombre: hora, dosis: "", hora, tomado, created_at: alta });

  it("no se listan como sin confirmar; las posteriores y las marcadas sí", () => {
    const filas = filasTomas([toma("08:00"), toma("09:00", true), toma("11:00")], [], "12:00", "2026-12-16");
    expect(filas.map((f) => [f.hora, f.estado])).toEqual([
      ["09:00", "tomada"],
      ["11:00", "sin-confirmar"],
    ]);
  });

  it("al día siguiente la misma hora cuenta", () => {
    expect(filasTomas([toma("08:00")], [], "12:00", "2026-12-17")).toHaveLength(1);
  });
});
