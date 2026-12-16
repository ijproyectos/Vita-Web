import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const createAdminClient = vi.fn();
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => createAdminClient() }));

import { eliminarCuenta } from "./nucleo";

type Fila = { id: string; preapproval_id: string | null };

function armar(filas: Fila[], error: { code: string } | null = null) {
  const deleteUser = vi.fn(async () => ({ error: null }));
  const rpc = vi.fn(async () => ({ data: true, error: null }));
  const consulta = { select: () => consulta, eq: () => consulta, neq: async () => ({ data: error ? null : filas, error }) };
  const list = vi.fn(async () => ({ data: [], error: null }));
  createAdminClient.mockReturnValue({
    from: () => consulta,
    rpc,
    storage: { from: () => ({ list, remove: vi.fn() }) },
    auth: { admin: { deleteUser } },
  });
  return { deleteUser, rpc, list };
}

/** Mercado Pago falso: `cancelar` responde al PUT, `leido` al GET. */
function mercadoPago(cancelar: number, leido: unknown = null) {
  const llamadas: string[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    llamadas.push(`${init.method} ${url}`);
    if (init.method === "PUT") return new Response("{}", { status: cancelar });
    return new Response(JSON.stringify(leido), { status: leido ? 200 : 500 });
  });
  return llamadas;
}

describe("eliminarCuenta y vita+", () => {
  beforeEach(() => {
    vi.stubEnv("MP_ACCESS_TOKEN", "test");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("cancela en Mercado Pago (también las pendientes) antes de borrar", async () => {
    const { deleteUser } = armar([
      { id: "s1", preapproval_id: "pre1" },
      { id: "s2", preapproval_id: "pre2" },
    ]);
    const llamadas = mercadoPago(200);
    expect(await eliminarCuenta("u")).toEqual({ ok: true });
    expect(llamadas).toEqual(["PUT https://api.mercadopago.com/preapproval/pre1", "PUT https://api.mercadopago.com/preapproval/pre2"]);
    expect(deleteUser).toHaveBeenCalledWith("u");
  });

  it("si Mercado Pago no cancela, no borra nada", async () => {
    const { deleteUser, list } = armar([{ id: "s1", preapproval_id: "pre1" }]);
    mercadoPago(500);
    const r = await eliminarCuenta("u");
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("no eliminamos tu cuenta") });
    expect(list).not.toHaveBeenCalled();
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it("si ya estaba cancelada en Mercado Pago, sigue", async () => {
    const { deleteUser } = armar([{ id: "s1", preapproval_id: "pre1" }]);
    mercadoPago(400, { id: "pre1", status: "cancelled" });
    expect((await eliminarCuenta("u")).ok).toBe(true);
    expect(deleteUser).toHaveBeenCalled();
  });

  it("sin token y con una suscripción viva, no borra", async () => {
    vi.stubEnv("MP_ACCESS_TOKEN", "");
    const { deleteUser } = armar([{ id: "s1", preapproval_id: "pre1" }]);
    expect((await eliminarCuenta("u")).ok).toBe(false);
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it("si no puede leer las suscripciones, no borra; sin la tabla, sí", async () => {
    const fallo = armar([], { code: "XX000" });
    expect((await eliminarCuenta("u")).ok).toBe(false);
    expect(fallo.deleteUser).not.toHaveBeenCalled();
    armar([], { code: "PGRST205" });
    expect((await eliminarCuenta("u")).ok).toBe(true);
  });
});
