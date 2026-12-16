import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const rpc = vi.fn();
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc }) }));

import { consumirCupoVoz, CUPOS_VOZ, MENSAJE_CUPO_GLOBAL, MENSAJE_CUPO_PERSONA } from "./cupo";

describe("cupo diario de voz", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  it("descuenta de la persona y del global", async () => {
    rpc.mockResolvedValue({ data: 0, error: null });
    expect(await consumirCupoVoz("u1", "hablar", 120)).toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledWith(
      "consumir_cupos",
      expect.objectContaining({
        p_claves: ["voz:hablar:u:u1:dia", "voz:hablar:global:dia"],
        p_cantidad: 120,
        p_maximos: [CUPOS_VOZ.hablar.persona, CUPOS_VOZ.hablar.global],
      })
    );
  });

  it.each([
    [1, MENSAJE_CUPO_PERSONA],
    [2, MENSAJE_CUPO_GLOBAL],
  ])("tope %i con su mensaje", async (data, mensaje) => {
    rpc.mockResolvedValue({ data, error: null });
    expect(await consumirCupoVoz("u1", "transcribir", 10)).toMatchObject({ ok: false, mensaje });
  });

  it("sin la 069 deja pasar", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "PGRST202" } });
    expect(await consumirCupoVoz("u1", "hablar", 1)).toEqual({ ok: true });
  });
});
