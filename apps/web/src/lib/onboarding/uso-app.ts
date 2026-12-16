import type { UsoApp } from "@/lib/perfil/tipos";

// "¿A quién querés cuidar con vita?" (onboarding/para-quien): una casilla o
// las dos. A mí = "yo", a alguien de mi familia = "cuido", las dos = "ambos".
export type OpcionCuidar = "yo" | "familia";

export function usoDeSeleccion(sel: readonly OpcionCuidar[]): UsoApp | null {
  const yo = sel.includes("yo");
  const familia = sel.includes("familia");
  if (yo && familia) return "ambos";
  if (familia) return "cuido";
  if (yo) return "yo";
  return null;
}
