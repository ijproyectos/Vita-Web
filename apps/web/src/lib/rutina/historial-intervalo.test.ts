import { describe, expect, it } from "vitest";
import type { Medicamento } from "@/lib/medicamentos/tipos";
import { esperadosEn } from "./historial";

const base = {
  id: "v",
  nombre: "Vitamina D",
  dosis: null,
  unidad: "UI",
  hora_programada: "09:00:00",
  momento_dia: "mañana",
  dias_recurrentes: [],
  created_at: "2026-12-05T12:00:00Z",
} as unknown as Medicamento;

describe("esperadosEn con «cada cierto tiempo»", () => {
  const vitD = { ...base, fecha_inicio: "2026-10-15", intervalo_cantidad: 2, intervalo_unidad: "meses" } as Medicamento;
  it("una toma anterior a cargarlo no cuenta como olvidada", () => {
    expect(esperadosEn([vitD], "2026-10-15")).toEqual([]);
  });
  it("las siguientes sí", () => {
    expect(esperadosEn([vitD], "2026-12-15").map((m) => m.id)).toEqual(["v"]);
    expect(esperadosEn([vitD], "2026-12-16")).toEqual([]);
  });
  it("un remedio por días sigue usando fecha_inicio como «desde»", () => {
    const diario = { ...base, fecha_inicio: "2026-11-01" } as Medicamento;
    expect(esperadosEn([diario], "2026-11-02").map((m) => m.id)).toEqual(["v"]);
  });
});
