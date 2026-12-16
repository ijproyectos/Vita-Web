import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { detectarDosisVencidas } = await import("./nucleo");

/** Cada tabla devuelve sus filas, ignorando los filtros. */
function base(tablas: Record<string, unknown[]>): SupabaseClient {
  const from = (tabla: string) => {
    const q: Record<string, unknown> = {};
    for (const k of ["select", "eq", "neq", "in", "not", "is"]) q[k] = () => q;
    q.then = (r: (v: unknown) => unknown) => Promise.resolve({ data: tablas[tabla] ?? [], error: null }).then(r);
    return q;
  };
  return { from } as unknown as SupabaseClient;
}

const med = (created_at: string) => ({ id: "m1", usuario_id: "elder", nombre: "Losartán", dosis: "50", unidad: "mg", hora_programada: "08:00", dias_recurrentes: [], created_at });
const vinculos = [{ elder_id: "elder", cuidador_id: "c1", rol: "ver", relacion: null }];
const ahora = new Date("2026-10-11T03:10:00Z"); // 00:10 AR del 11/10

const vencidas = (creado: string) => detectarDosisVencidas(base({ medicamentos: [med(creado)], vinculos_cuidador: vinculos }), ahora, 0);

describe("detectarDosisVencidas y el alta del medicamento", () => {
  it("no alerta por la dosis de ayer anterior al alta", async () => {
    expect(await vencidas("2026-10-11T02:00:00Z")).toEqual([]); // cargado a las 23:00 AR
  });
  it("alerta si el medicamento ya existía a la hora de la dosis", async () => {
    expect(await vencidas("2026-10-01T12:00:00Z")).toHaveLength(1);
  });
});

describe("la dosis de hoy y el alta del medicamento", () => {
  const aLas12 = new Date("2026-10-11T15:00:00Z"); // 12:00 AR del 11/10
  const hoy = (creado: string) => detectarDosisVencidas(base({ medicamentos: [med(creado)], vinculos_cuidador: vinculos }), aLas12, 30);

  it("no alerta si se cargó después de la hora (09:00 AR para las 08:00)", async () => {
    expect(await hoy("2026-10-11T12:00:00Z")).toEqual([]);
  });
  it("alerta si se cargó antes de la hora", async () => {
    expect(await hoy("2026-10-11T10:00:00Z")).toHaveLength(1); // 07:00 AR
  });
});
