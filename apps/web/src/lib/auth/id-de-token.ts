/**
 * `sub` de un access token leído SIN verificar la firma. Nunca para autorizar:
 * solo para decisiones cuyo peor caso, con una cookie falsa, afecta a quien la
 * falsificó (la base y `getUser()` validan el token donde importa).
 */
export function idDeToken(token: string | null | undefined): string | null {
  try {
    const carga = JSON.parse(Buffer.from(token?.split(".")[1] ?? "", "base64url").toString("utf8")) as { sub?: unknown };
    return typeof carga.sub === "string" ? carga.sub : null;
  } catch {
    return null;
  }
}
