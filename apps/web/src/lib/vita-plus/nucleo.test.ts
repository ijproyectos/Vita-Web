import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const createAdminClient = vi.fn();
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => createAdminClient() }));

import { procesarNotificacionVitaPlus } from "./nucleo";

const REFERENCIA = "3f2b8c1a-9d4e-4f6a-b1c2-7a8d9e0f1a2b";
const propio = {
  id: "pre1",
  status: "authorized",
  external_reference: REFERENCIA,
  reason: "vita+ mensual",
  back_url: "https://vita.test/app/vita-plus/gracias",
};

/** La base no conoce la suscripción (la cuenta se borró). */
function base() {
  const rpc = vi.fn(async () => ({ data: true, error: null }));
  const consulta = { select: () => consulta, eq: () => consulta, maybeSingle: async () => ({ data: null, error: null }) };
  createAdminClient.mockReturnValue({ from: () => consulta, rpc });
  return rpc;
}

function mercadoPago(preapproval: object, cancelar = 200) {
  const cancelados: string[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (init.method === "PUT") {
      cancelados.push(url);
      return new Response("{}", { status: cancelar });
    }
    const pago = { preapproval_id: "pre1", transaction_amount: 8990, currency_id: "ARS", payment: { id: 7, status: "approved" } };
    return new Response(JSON.stringify(url.includes("authorized_payments") ? pago : preapproval));
  });
  return cancelados;
}

describe("webhook: preapproval que no está en la base", () => {
  beforeEach(() => {
    vi.stubEnv("MP_ACCESS_TOKEN", "test");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://vita.test");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each(["subscription_preapproval", "subscription_authorized_payment"] as const)("si es nuestro lo anota y lo cancela (%s)", async (topic) => {
    const rpc = base();
    const cancelados = mercadoPago(propio);
    const r = await procesarNotificacionVitaPlus(topic, "x1");
    expect(r).toEqual({ http: 200, cuerpo: { handled: "orphan_cancelled" } });
    expect(cancelados).toEqual(["https://api.mercadopago.com/preapproval/pre1"]);
    expect(rpc).toHaveBeenCalledWith("anotar_pago_no_acreditado_vita_plus", expect.anything());
  });

  it("si falla la cancelación, pide reintento", async () => {
    base();
    mercadoPago(propio, 500);
    expect((await procesarNotificacionVitaPlus("subscription_preapproval", "pre1")).http).toBe(503);
  });

  it.each([
    ["otra app (reason)", { ...propio, reason: "moni pro" }],
    ["otro sitio (back_url)", { ...propio, back_url: "http://localhost:3000/app/vita-plus/gracias" }],
    ["sin back_url", { ...propio, back_url: undefined }],
    ["referencia ajena", { ...propio, external_reference: "pedido-123" }],
    ["ya cancelado", { ...propio, status: "cancelled" }],
  ])("no cancela: %s", async (_, preapproval) => {
    base();
    const cancelados = mercadoPago(preapproval);
    expect((await procesarNotificacionVitaPlus("subscription_preapproval", "pre1")).http).toBe(200);
    expect(cancelados).toEqual([]);
  });
});
