import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/notificaciones/familia", () => ({ avisarPersonaEnVita: vi.fn() }));
vi.mock("@/lib/cuidadores/nucleo", () => ({ generarCodigo: () => "123456" }));
const createAdminClient = vi.fn();
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => createAdminClient() }));

import { admiteCodigoAcceso, entrarConCodigo, generarCodigoAcceso, verCodigo } from "./nucleo";

type Cuenta = { email: string; app_metadata?: Record<string, unknown>; user_metadata?: Record<string, unknown> };

const filaCodigo = {
  id: "c1",
  elder_id: "elder",
  cuidador_id: "cuidador",
  salt: "s",
  codigo_hash: createHash("sha256").update("s123456").digest("hex"),
};

/** Consulta encadenable: `await` o `maybeSingle()` resuelven según la tabla y la operación. */
function consulta(tabla: string) {
  let op = "select";
  let porElder = false;
  const respuesta = () => {
    if (tabla === "intentos_codigo") return { count: 1, error: null };
    if (tabla === "codigos_acceso") return { data: op === "select" ? [filaCodigo] : [{ id: "c1" }], error: null };
    if (tabla === "vinculos_cuidador") return { data: porElder ? { id: "v1" } : null, error: null };
    if (tabla === "perfiles") return { data: { nombre: "Elsa Paz" }, error: null };
    return { data: null, error: null };
  };
  const q: Record<string, unknown> = {};
  for (const m of ["gte", "is", "not", "gt", "lt", "limit", "select"]) q[m] = () => q;
  for (const m of ["insert", "update", "delete"]) q[m] = () => ((op = m), q);
  q.eq = (columna: string) => {
    if (columna === "elder_id") porElder = true;
    return q;
  };
  q.maybeSingle = async () => respuesta();
  q.then = (ok: (v: unknown) => unknown) => Promise.resolve(respuesta()).then(ok);
  return q;
}

function armar(cuenta: Cuenta) {
  const generateLink = vi.fn(async () => ({ data: { properties: { hashed_token: "t" } }, error: null }));
  const insert = vi.fn(async () => ({ error: null }));
  createAdminClient.mockReturnValue({
    from: consulta,
    rpc: async () => ({ data: 1, error: null }),
    auth: { admin: { getUserById: async () => ({ data: { user: cuenta }, error: null }), generateLink } },
  });
  const verifyOtp = vi.fn(async () => ({ data: { user: { id: "elder" } }, error: null }));
  const sesion = { auth: { verifyOtp, signOut: vi.fn() }, from: () => ({ insert }) } as never;
  return { sesion, generateLink, verifyOtp, insert };
}

const gestionado: Cuenta = { email: "gestionado-x@usuarios.soyvita.com.ar", app_metadata: { tipo: "perfil_gestionado" } };
const UUID = "3f2b8c1a-9d4e-4f6a-b1c2-7a8d9e0f1a2b";
const legado: Cuenta = { email: `cuidado-${UUID}@usuarios.soyvita.com.ar`, user_metadata: {} };
const DOMINIOS_PARECIDOS = [
  `cuidado-${UUID}@usuarios.soyvita.com.ar.evil.com`,
  `cuidado-${UUID}@usuarios-soyvita.com.ar`,
  `cuidado-${UUID}@usuariosxsoyvita.com.ar`,
  `cuidado-${UUID}@soyvita.com.ar`,
  `x.cuidado-${UUID}@usuarios.soyvita.com.ar`,
  `cuidado-elsa@usuarios.soyvita.com.ar`,
  `cuidado-${UUID}+x@usuarios.soyvita.com.ar`,
];
const NO_GESTIONADAS: [string, Cuenta][] = [
  ["una cuenta real", { email: "elsa@example.com", app_metadata: { provider: "google" } }],
  ["una marca puesta en user_metadata", { email: "a@example.com", user_metadata: { tipo: "perfil_gestionado" } }],
  ["un email del dominio interno", { email: "gestionado-x@usuarios.soyvita.com.ar", app_metadata: {} }],
  ...DOMINIOS_PARECIDOS.map((email): [string, Cuenta] => [email, { email, app_metadata: {} }]),
];

describe("acceso por código: solo perfiles gestionados", () => {
  beforeEach(() => vi.clearAllMocks());

  it.each(NO_GESTIONADAS)("no abre sesión en %s", async (_, cuenta) => {
    const { sesion, generateLink, verifyOtp } = armar(cuenta);
    expect(await entrarConCodigo(sesion, "123456", "1.1.1.1")).toEqual({ ok: false, motivo: "invalido" });
    expect(generateLink).not.toHaveBeenCalled();
    expect(verifyOtp).not.toHaveBeenCalled();
  });

  it.each(NO_GESTIONADAS)("no muestra la vista previa de %s", async (_, cuenta) => {
    armar(cuenta);
    expect(await verCodigo("123456", "1.1.1.1")).toEqual({ ok: false, motivo: "invalido" });
  });

  it.each(NO_GESTIONADAS)("no genera un código para %s", async (_, cuenta) => {
    const { sesion, insert } = armar(cuenta);
    expect((await generarCodigoAcceso(sesion, "cuidador", "elder")).status).toBe("error");
    expect(insert).not.toHaveBeenCalled();
  });

  it.each([
    ["un perfil gestionado", gestionado],
    ["una cuenta por código anterior a la marca", legado],
  ])("%s genera, ve y entra con el código", async (_, cuenta) => {
    const { sesion, insert } = armar(cuenta);
    expect(await admiteCodigoAcceso("elder")).toBe(true);
    expect((await generarCodigoAcceso(sesion, "cuidador", "elder")).status).toBe("success");
    expect(insert).toHaveBeenCalled();
    expect((await verCodigo("123456", "1.1.1.1")).ok).toBe(true);
    expect(await entrarConCodigo(sesion, "123456", "1.1.1.1")).toEqual({ ok: true });
  });
});
