import { nombreConMayuscula } from "@/lib/perfil/formato";

// Lógica pura del selector de fecha de nacimiento (rueda Día / Mes / Año) y
// del nombre escrito en la charla del onboarding.

export const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"] as const;

/** Cuántos días tiene ese mes (1-12) en ese año (29 de febrero solo en bisiestos). */
export function diasDelMes(anio: number, mes: number): number {
  return new Date(Date.UTC(anio, mes, 0)).getUTCDate();
}

/** Años de la rueda, de menor a mayor (como la rueda del celular): los últimos 110 hasta el actual. */
export function aniosRueda(anioActual: number): number[] {
  return Array.from({ length: 111 }, (_, i) => anioActual - 110 + i);
}

/** Año en el que arranca la rueda: el que ya se sabe, el que sale de la edad, o uno probable. */
export function anioInicialRueda(opciones: { anio: number | null; edad: number | null; anioActual: number; esOtraPersona: boolean }): number {
  if (opciones.anio !== null) return opciones.anio;
  if (opciones.edad !== null) return opciones.anioActual - opciones.edad;
  // Quien cuida suele cargar a sus papás; quien se carga a sí mismo, adulto.
  return opciones.esOtraPersona ? opciones.anioActual - 75 : opciones.anioActual - 45;
}

/** "12 de marzo de 1950", para la burbuja de quien respondió. */
export function textoFechaElegida(dia: number, mes: number, anio: number): string {
  return `${dia} de ${MESES[mes - 1].toLowerCase()} de ${anio}`;
}

/**
 * El nombre de lo que se escribió en "¿Cómo se llama…?": sin "se llama" / "es"
 * delante, sin lo que venga después de una coma o un número (puede ser la
 * fecha), con mayúscula. "" si no queda nada.
 */
export function nombreEscrito(texto: string): string {
  const antes = texto.split(/[,;\d]/)[0] ?? "";
  const limpio = antes
    .replace(/^\s*(?:(?:mi|tu)\s+\S+\s+)?(?:se\s+llama|ella\s+es|él\s+es|el\s+es|es)\s+/i, "")
    .replace(/\s+(?:y\s+)?(?:naci[óo]|tiene|cumple)(?=\s|$).*$/i, "")
    .replace(/[.!¡¿?"']/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
  return limpio ? nombreConMayuscula(limpio) : "";
}
