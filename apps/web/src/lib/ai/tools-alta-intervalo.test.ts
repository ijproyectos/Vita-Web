import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/medicamentos/nucleo", () => ({ agregar: vi.fn(), agregarMultiMomento: vi.fn(), listarTodos: vi.fn() }));
const { agregar, agregarMultiMomento, listarTodos } = await import("@/lib/medicamentos/nucleo");
const { ejecutarTool } = await import("./tools");
const ctx = { supabase: {} as SupabaseClient, usuarioId: "propio", familia: [] };

const fila = {
  id: "v",
  nombre: "Vitamina D",
  dosis: "100000",
  unidad: "UI",
  hora_programada: "09:00:00",
  momento_dia: "mañana",
  dias_recurrentes: [],
  fecha_inicio: "2026-12-15",
  intervalo_cantidad: 2,
  intervalo_unidad: "meses",
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(listarTodos).mockResolvedValue([]);
});
afterEach(() => vi.restoreAllMocks());

describe("add_medication cada cierto tiempo", () => {
  it("guarda el intervalo (cada 2 meses desde el 15) y le devuelve a vita la próxima fecha", async () => {
    vi.mocked(agregarMultiMomento).mockResolvedValue([fila] as never);
    const r = await ejecutarTool(
      "add_medication",
      { name: "Vitamina D", scheduled_time: "09:00", every_amount: 2, every_unit: "months", first_date: "2026-12-15", recurring_days: ["monday"] },
      ctx
    );
    expect(agregar).not.toHaveBeenCalled();
    const [, , datos] = vi.mocked(agregarMultiMomento).mock.calls[0];
    expect(datos.intervalo).toEqual({ cantidad: 2, unidad: "meses", desde: "2026-12-15" });
    // Con intervalo, los días de la semana no se guardan.
    expect(datos.diasRecurrentes).toEqual([]);
    expect(JSON.parse(r.contenido)[0]).toMatchObject({ every: "Cada 2 meses" });
  });

  it("sin la fecha de la primera toma no guarda y le pide a vita que pregunte", async () => {
    const r = await ejecutarTool("add_medication", { name: "Vitamina D", scheduled_time: "09:00", every_amount: 2, every_unit: "months" }, ctx);
    expect(agregar).not.toHaveBeenCalled();
    expect(agregarMultiMomento).not.toHaveBeenCalled();
    expect(r.contenido).toContain("preguntale");
  });
});
