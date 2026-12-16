import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const rpc = vi.fn();
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc }) }));

import { reclamarVinculoConFreno, reservarIntentoCodigo } from "./freno-codigo";

const datos = { usuarioId: "u", codigo: "123456", ipHash: "h" };
const rpcSesion = vi.fn(async () => ({ data: [{ cuidador_id: "c", nombre: "Mica" }], error: null }));
const sesion = { rpc: rpcSesion } as never;

describe("canje con freno", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  it("usa la función con freno y la cuenta de la sesión", async () => {
    rpc.mockResolvedValue({ data: [{ vp_estado: "ok", vp_cuidador_id: "c", vp_nombre: "Mica" }], error: null });
    expect(await reclamarVinculoConFreno(sesion, datos)).toEqual({ cuidadorId: "c", nombre: "Mica" });
    expect(rpc).toHaveBeenCalledWith("reclamar_vinculo_con_freno", { p_usuario: "u", p_codigo: "123456", p_ip_hash: "h" });
    expect(rpcSesion).not.toHaveBeenCalled();
  });

  it.each(["demasiados_intentos", "codigo_no_encontrado", "codigo_expirado"])("devuelve el motivo %s", async (motivo) => {
    rpc.mockResolvedValue({ data: [{ vp_estado: motivo }], error: null });
    expect(await reclamarVinculoConFreno(sesion, datos)).toMatchObject({ error: motivo });
  });

  it("sin la 069 usa la RPC anterior", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "PGRST202" } });
    expect(await reclamarVinculoConFreno(sesion, datos)).toEqual({ cuidadorId: "c", nombre: "Mica" });
  });

  it("ante otro error no reintenta por el camino sin freno", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "57014" } });
    expect(await reclamarVinculoConFreno(sesion, datos)).toMatchObject({ error: "error_desconocido" });
    expect(rpcSesion).not.toHaveBeenCalled();
  });

  it("reservar: bloqueado, sin la 069 y con error", async () => {
    const admin = { rpc } as never;
    rpc.mockResolvedValue({ data: null, error: null });
    expect(await reservarIntentoCodigo(admin, "h")).toBeNull();
    rpc.mockResolvedValue({ data: null, error: { code: "PGRST202" } });
    expect(await reservarIntentoCodigo(admin, "h")).not.toBeNull();
    rpc.mockResolvedValue({ data: null, error: { code: "57014" } });
    expect(await reservarIntentoCodigo(admin, "h")).toBeNull();
  });
});
