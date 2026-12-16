// Estado de la charla del onboarding (/onboarding/conversar), PURO.
//
// Antes cada paso encadenaba al siguiente con una pregunta fija y los datos
// vivían en useState sueltos: cualquier camino que volvía a pasar por un paso
// (recargar la página, "Sumarme yo" después de cargar a otra persona, el
// formulario alternativo) repetía preguntas ya contestadas. Ahora hay UN
// estado por persona (la que se cuida y "vos") y UNA función, `proximoPaso`,
// que decide qué falta preguntar a partir de lo que ya se sabe.
import type { Nacimiento } from "./nacimiento";

// Turnos y mediciones no se preguntan en la charla (decisión 2026-12-14): Inicio
// los ofrece después en "vita te puede recordar…".
export type PasoConversacion = "nacimiento" | "condiciones" | "alergias" | "remedios";

export type EstadoPersona = {
  /** Lo que se sabe del nacimiento (null = nunca se preguntó). */
  nacimiento: Nacimiento | null;
  /** Se contestó o se salteó explícitamente: no se vuelve a preguntar. */
  nacimientoRespondido: boolean;
  /** null = sin responder; [] = dijo que no tiene. */
  condiciones: string[] | null;
  alergias: string[] | null;
  remediosRespondido: boolean;
};

export function estadoVacio(): EstadoPersona {
  return {
    nacimiento: null,
    nacimientoRespondido: false,
    condiciones: null,
    alergias: null,
    remediosRespondido: false,
  };
}

function unir(a: string[] | null, b: string[] | null | undefined): string[] | null {
  if (b === null || b === undefined) return a;
  const base = a ?? [];
  const vistos = new Set(base.map((x) => x.toLowerCase()));
  return [...base, ...b.filter((x) => !vistos.has(x.toLowerCase()))];
}

/**
 * Suma una respuesta nueva al estado. Lo ya respondido nunca se pisa con un
 * vacío: un `null`/`undefined` del parcial se ignora, las listas se unen sin
 * duplicados y un nacimiento "nada" no borra uno conocido. Un nacimiento más
 * completo (fecha) reemplaza a uno menos completo (año/edad).
 */
export function mezclarEstado(actual: EstadoPersona, parcial: Partial<EstadoPersona>): EstadoPersona {
  const nac = parcial.nacimiento ?? null;
  const nacimiento = nac && nac.tipo !== "nada" && nac.tipo !== "invalido" && pesoNacimiento(nac) >= pesoNacimiento(actual.nacimiento) ? nac : actual.nacimiento;
  return {
    nacimiento,
    nacimientoRespondido: actual.nacimientoRespondido || Boolean(parcial.nacimientoRespondido),
    condiciones: unir(actual.condiciones, parcial.condiciones),
    alergias: unir(actual.alergias, parcial.alergias),
    remediosRespondido: actual.remediosRespondido || Boolean(parcial.remediosRespondido),
  };
}

function pesoNacimiento(n: Nacimiento | null): number {
  if (!n) return 0;
  if (n.tipo === "fecha") return 3;
  if (n.tipo === "solo-anio") return 2;
  if (n.tipo === "solo-edad") return 1;
  return 0;
}

/** Primer paso sin contestar, en el orden de la charla; null = no falta nada. */
export function proximoPaso(e: EstadoPersona): PasoConversacion | null {
  if (!e.nacimientoRespondido) return "nacimiento";
  if (e.condiciones === null) return "condiciones";
  if (e.alergias === null) return "alergias";
  if (!e.remediosRespondido) return "remedios";
  return null;
}

type PerfilConocido = {
  fecha_nacimiento?: string | null;
  edad_rango?: string | null;
  condiciones?: { label: string }[] | null;
  alergias?: string[] | null;
};

/**
 * Estado inicial de la cuenta propia a partir de lo ya guardado (recargar la
 * página no tiene que repetir preguntas). "Ninguna" no deja rastro en la base,
 * así que condiciones/alergias vacías cuentan como sin responder.
 */
export function estadoDesdePerfil(
  perfil: PerfilConocido | null,
  extras: { tieneRemedios: boolean },
  hoyISO: string
): EstadoPersona {
  let estado = estadoVacio();
  if (!perfil) return estado;
  const fecha = perfil.fecha_nacimiento?.slice(0, 10);
  if (fecha) {
    const anio = Number(fecha.slice(0, 4));
    const hoy = Number(hoyISO.slice(0, 4));
    estado = mezclarEstado(estado, {
      nacimiento: { tipo: "fecha", fecha, edad: hoy - anio },
      nacimientoRespondido: true,
    });
  } else if (perfil.edad_rango) {
    // Hay un rango/año declarado: alcanza para no volver a preguntar.
    estado = { ...estado, nacimientoRespondido: true };
  }
  const condiciones = (perfil.condiciones ?? []).map((c) => c.label).filter(Boolean);
  if (condiciones.length > 0) estado = mezclarEstado(estado, { condiciones });
  if ((perfil.alergias ?? []).length > 0) estado = mezclarEstado(estado, { alergias: perfil.alergias ?? [] });
  if (extras.tieneRemedios) estado = { ...estado, remediosRespondido: true };
  return estado;
}

// --- Nombres de remedios -----------------------------------------------------

export const MAXIMO_REMEDIOS_POR_CHARLA = 12;

function capitalizar(texto: string): string {
  const t = texto.trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

// Una coma entre dos cifras es el decimal de una dosis ("0,5 mg"), no separa remedios.
const SEPARADOR_REMEDIOS = /(?<!\d),|,(?!\d)|[;\n]|\s+y\s+|\s+e\s+/i;

/** "Losartán, Metformina y Aspirina" -> 3 nombres, sin repetidos y con mayúscula. */
export function separarNombresRemedios(texto: string): string[] {
  const vistos = new Set<string>();
  const nombres: string[] = [];
  for (const crudo of texto.split(SEPARADOR_REMEDIOS)) {
    const nombre = capitalizar(crudo.replace(/^\s*(el|la|los|las)\s+/i, ""));
    const clave = nombre.toLowerCase();
    if (!nombre || vistos.has(clave)) continue;
    vistos.add(clave);
    nombres.push(nombre);
  }
  return nombres.slice(0, MAXIMO_REMEDIOS_POR_CHARLA);
}

// --- Remedios dictados -------------------------------------------------------

export type RemedioDictado = { nombre: string; dosis: string };

const DOSIS_DICTADA = /\b(?:de\s+)?(\d+(?:[.,]\d+)*)\s*(mg|mcg|µg|g|ml|ui|miligramos?|microgramos?|gramos?|mililitros?)\b/i;
const UNIDAD_CORTA: Record<string, string> = { miligramo: "mg", miligramos: "mg", microgramo: "mcg", microgramos: "mcg", "µg": "mcg", gramo: "g", gramos: "g", mililitro: "ml", mililitros: "ml" };
// Lo que se dice antes o después del nombre y no es el remedio.
const RELLENO_INICIO = /^\s*(?:(?:yo\s+)?(?:s[ií]|tomo|toma|tomás|tomamos|toman|también|tambien|además|ademas|y|un|una|el|la|los|las)\s+)+/i;
const RELLENO_FIN = /\s+(?:a\s+la\s+(?:mañana|manana|tarde|noche)|al\s+mediod[ií]a|a\s+la\s+hora\s+de\s+\w+|antes\s+de\s+\w+|despu[eé]s\s+de\s+\w+|con\s+(?:el|la)\s+\w+|todos\s+los\s+d[ií]as|cada\s+\w+(?:\s+\w+)?|por\s+(?:la|el)\s+\w+|una\s+vez.*|dos\s+veces.*|\d+\s+veces.*)$/i;

const RESPUESTA_NO = /^(?:no|nop|nada|ningun[oa]|ahora no|por ahora no|ningun[oa] por ahora)(?: (?:nada|ningun[oa]|gracias))?$|^no (?:tomo|toma|tomamos)(?: (?:nada|ningun[oa]|remedios|ningun remedio))?$/;
const RESPUESTA_SI = /^(?:si|sip|claro|dale|ok|okey|bueno)(?: (?:si|claro|tomo|toma|tomamos|algunos?))?$/;

/** "No", "ninguno", "sí"… son respuestas a la pregunta, no el nombre de un remedio. */
export function leerRespuestaRemedios(texto: string): "no" | "si" | null {
  const t = texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  if (RESPUESTA_NO.test(t)) return "no";
  return RESPUESTA_SI.test(t) ? "si" : null;
}

/**
 * Lo que la persona dicta o escribe cuando le preguntan por sus remedios:
 * "Tomo Losartán de 50 mg a la mañana y Metformina 850" -> [{Losartán, 50 mg},
 * {Metformina, ""}]. Solo separa nombres y una dosis con unidad; la hora, los
 * días y lo demás se completan en la tarjeta. Sin IA (instantáneo).
 */
export function leerRemediosDictados(texto: string): RemedioDictado[] {
  // El punto entre cifras es decimal ("0.5 mg") y ".5" es "0,5": no se borran.
  const limpio = texto
    .replace(/(^|\s)[.,](?=\d)/g, "$10,")
    .replace(/(?<!\d)\.|\.(?!\d)|[!¡¿?]/g, " ")
    .replace(/\s+/g, " ");
  const vistos = new Set<string>();
  const salida: RemedioDictado[] = [];
  for (const trozo of separarNombresRemedios(limpio)) {
    let resto = trozo;
    let dosis = "";
    const d = resto.match(DOSIS_DICTADA);
    if (d) {
      const unidad = d[2].toLowerCase();
      // "1.000 UI" son mil (separador de miles); "0.5" es un decimal.
      const numero = /^[1-9]\d{0,2}(\.\d{3})+$/.test(d[1]) ? d[1].replace(/\./g, "") : d[1].replace(".", ",");
      dosis = `${numero} ${UNIDAD_CORTA[unidad] ?? unidad}`;
      resto = resto.replace(d[0], " ");
    }
    for (let i = 0; i < 3; i++) resto = resto.replace(RELLENO_FIN, "");
    resto = resto.replace(RELLENO_INICIO, "").replace(/\s+de\s*$/i, "").trim();
    // Un número suelto al final es la dosis sin unidad. Una sola cifra sin dosis queda: es parte del nombre ("Omega 3").
    resto = resto.replace(dosis ? /\s+\d+(?:[.,]\d+)*$/ : /\s+(?:\d{2,}|\d+[.,]\d+)(?:[.,]\d+)*$/, "");
    const nombre = capitalizar(resto);
    if (!nombre || /^[\d.,]+$/.test(nombre) || leerRespuestaRemedios(nombre) || vistos.has(nombre.toLowerCase())) continue;
    vistos.add(nombre.toLowerCase());
    salida.push({ nombre, dosis });
  }
  return salida;
}
