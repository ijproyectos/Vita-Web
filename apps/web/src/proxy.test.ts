import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { proxy } from "./proxy";

// Cliente real de @supabase/ssr; solo se simula la red de Auth.
const jwt = (sub: string) => `x.${Buffer.from(JSON.stringify({ sub })).toString("base64url")}.y`;
const sesion = (sub: string, vence: number) => ({
  access_token: jwt(sub),
  refresh_token: "refresco",
  token_type: "bearer",
  expires_in: 3600,
  expires_at: vence,
  user: { id: sub },
});
const ahora = () => Math.floor(Date.now() / 1000);

function pedido(ruta: string, cookies: Record<string, string>) {
  const cookie = Object.entries(cookies)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join("; ");
  return new NextRequest(`https://vita.test${ruta}`, { headers: { cookie } });
}

const conSesion = (vence: number) => ({ "sb-proyecto-auth-token": JSON.stringify(sesion("u1", vence)) });

describe("proxy: sesión", () => {
  const fetchFalso = vi.fn(async (url: string | URL | Request) =>
    String(url).includes("/token")
      ? Response.json(sesion("u1", ahora() + 3600))
      : Response.json({ id: "u1", email: "a@b.com" })
  );
  const llamadas = () => fetchFalso.mock.calls.map(([url]) => new URL(String(url)).pathname);

  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://proyecto.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
    vi.stubGlobal("fetch", fetchFalso);
    fetchFalso.mockClear();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("con un token vigente no llama a Auth en la app", async () => {
    await proxy(pedido("/app", conSesion(ahora() + 3600)));
    expect(llamadas()).toEqual([]);
  });

  it("con un token vencido lo renueva y manda la cookie nueva", async () => {
    const respuesta = await proxy(pedido("/app", conSesion(ahora() - 60)));
    expect(llamadas()).toEqual(["/auth/v1/token"]);
    expect(respuesta.cookies.get("sb-proyecto-auth-token")?.value).toBeTruthy();
  });

  it("el panel sigue verificando con getUser", async () => {
    await proxy(pedido("/adminvita", conSesion(ahora() + 3600)));
    expect(llamadas()).toEqual(["/auth/v1/user"]);
  });

  it("guardia del modo simple: redirige a quien tiene la cookie de su cuenta", async () => {
    const r = await proxy(pedido("/app/perfil", { ...conSesion(ahora() + 3600), vita_modo_simple: "u1" }));
    expect(r.headers.get("location")).toBe("https://vita.test/app/modo-simple");
  });

  it("sin sesión y con la cookie de modo simple va al login por código", async () => {
    const r = await proxy(pedido("/app", { vita_modo_simple: "u1" }));
    expect(r.headers.get("location")).toBe("https://vita.test/login?modo=simple");
  });
});
