import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { recordatoriosPendientesDe } from "./recordatorios";

const med = { id: "m1", nombre: "Losartan", hora_programada: "09:00", tomado: false };

describe("recordatoriosPendientesDe", () => {
  it("includes a reminded dose that was not taken", () => {
    expect(recordatoriosPendientesDe([med], new Set(["m1"]))).toEqual([
      { medicamentoId: "m1", nombre: "Losartan", horaProgramada: "09:00" },
    ]);
  });

  it("excludes a reminded dose already taken", () => {
    expect(recordatoriosPendientesDe([{ ...med, tomado: true }], new Set(["m1"]))).toEqual([]);
  });

  it("excludes a dose nobody reminded", () => {
    expect(recordatoriosPendientesDe([med], new Set(["other"]))).toEqual([]);
  });
});
