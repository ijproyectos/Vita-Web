// ¿Toca este medicamento tal día? ÚNICA regla de toda la app (pantallas, cron,
// adherencia, stock, observaciones, resumen para el médico). PURO.
//
// Dos formas de programar un medicamento:
//   - por días de la semana (`dias_recurrentes`; vacío = todos los días);
//   - "cada cierto tiempo" (migración 066): cada `intervalo_cantidad`
//     días/semanas/meses contando desde `fecha_inicio`. Si el día de
//     `fecha_inicio` no existe en un mes (31 en abril), toca el último día de ese mes.
// En las dos, `fecha_fin` (inclusive) corta el tratamiento. Sin la 066 las
// columnas faltan (undefined) y todo sigue por días de la semana.
//
// Las fechas son "YYYY-MM-DD" en hora de Argentina (como `medicamentos_tomas.fecha`).

import type { DiaSemana } from "./tipos";

export type UnidadIntervalo = "dias" | "semanas" | "meses";
export const UNIDADES_INTERVALO: UnidadIntervalo[] = ["dias", "semanas", "meses"];

/** Lo mínimo de un medicamento para decidir si toca una fecha. */
export type ReglaToma = {
  dias_recurrentes?: DiaSemana[] | string[] | null;
  fecha_fin?: string | null;
  fecha_inicio?: string | null;
  intervalo_cantidad?: number | null;
  intervalo_unidad?: string | null;
};

export type Intervalo = { cantidad: number; unidad: UnidadIntervalo; desde: string };

const DIAS_POR_INDICE: DiaSemana[] = ["domingo", "lunes", "martes", "miercoles", "jueves", "viernes", "sabado"];

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

function partes(fecha: string): [number, number, number] {
  const [a, m, d] = fecha.slice(0, 10).split("-").map(Number);
  return [a, m, d];
}

/** Días entre dos fechas "YYYY-MM-DD" (b - a). */
export function diasEntreFechas(a: string, b: string): number {
  const [aa, am, ad] = partes(a);
  const [ba, bm, bd] = partes(b);
  return Math.round((Date.UTC(ba, bm - 1, bd) - Date.UTC(aa, am - 1, ad)) / 86_400_000);
}

function ultimoDiaDelMes(anio: number, mes: number): number {
  return new Date(Date.UTC(anio, mes, 0)).getUTCDate();
}

/** Día de la semana de una fecha "YYYY-MM-DD" (calendario, sin husos). */
export function diaSemanaDeFecha(fecha: string): DiaSemana {
  const [a, m, d] = partes(fecha);
  return DIAS_POR_INDICE[new Date(Date.UTC(a, m - 1, d)).getUTCDay()];
}

/** El intervalo del medicamento, o null si se programa por días de la semana (o el dato está incompleto). */
export function intervaloDe(m: ReglaToma): Intervalo | null {
  const cantidad = m.intervalo_cantidad;
  const unidad = m.intervalo_unidad;
  const desde = m.fecha_inicio?.slice(0, 10);
  if (typeof cantidad !== "number" || !Number.isInteger(cantidad) || cantidad < 1) return null;
  if (!UNIDADES_INTERVALO.includes(unidad as UnidadIntervalo)) return null;
  if (!desde || !FECHA.test(desde)) return null;
  return { cantidad, unidad: unidad as UnidadIntervalo, desde };
}

/** ¿El tratamiento sigue vigente esa fecha? `fecha_fin` es inclusive; sin ella no termina. */
function vigente(m: ReglaToma, fecha: string): boolean {
  return !m.fecha_fin || fecha <= m.fecha_fin.slice(0, 10);
}

function tocaPorIntervalo(iv: Intervalo, fecha: string): boolean {
  if (fecha < iv.desde) return false;
  if (iv.unidad === "dias") return diasEntreFechas(iv.desde, fecha) % iv.cantidad === 0;
  if (iv.unidad === "semanas") return diasEntreFechas(iv.desde, fecha) % (7 * iv.cantidad) === 0;
  const [da, dm, dd] = partes(iv.desde);
  const [fa, fm, fd] = partes(fecha);
  const meses = (fa - da) * 12 + (fm - dm);
  if (meses % iv.cantidad !== 0) return false;
  return fd === Math.min(dd, ultimoDiaDelMes(fa, fm));
}

/** ¿Toca tomarlo ese día (fecha AR "YYYY-MM-DD")? */
export function tocaEnFecha(m: ReglaToma, fecha: string): boolean {
  if (!vigente(m, fecha)) return false;
  const iv = intervaloDe(m);
  if (iv) return tocaPorIntervalo(iv, fecha);
  const dias = m.dias_recurrentes ?? [];
  return dias.length === 0 || (dias as string[]).includes(diaSemanaDeFecha(fecha));
}

/** Próxima fecha (desde `desde` inclusive) en que toca, buscando hasta `maxDias`; null si no hay. */
export function proximaFecha(m: ReglaToma, desde: string, maxDias = 400): string | null {
  const [a, mm, d] = partes(desde);
  for (let i = 0; i <= maxDias; i++) {
    const f = new Date(Date.UTC(a, mm - 1, d + i)).toISOString().slice(0, 10);
    if (m.fecha_fin && f > m.fecha_fin.slice(0, 10)) return null;
    if (tocaEnFecha(m, f)) return f;
  }
  return null;
}

/** Tomas por día en promedio (para "¿cuántos días me alcanza el stock?"). */
export function tomasPorDia(m: ReglaToma): number {
  const iv = intervaloDe(m);
  if (iv) {
    const dias = iv.unidad === "dias" ? iv.cantidad : iv.unidad === "semanas" ? 7 * iv.cantidad : 30.44 * iv.cantidad;
    return 1 / dias;
  }
  const n = m.dias_recurrentes?.length ?? 0;
  return n === 0 ? 1 : Math.min(7, n) / 7;
}

const NOMBRE_UNIDAD: Record<UnidadIntervalo, [string, string]> = {
  dias: ["día", "días"],
  semanas: ["semana", "semanas"],
  meses: ["mes", "meses"],
};

/** "Cada 2 meses", "Cada día", "Cada 3 semanas"; null si no tiene intervalo. */
export function textoIntervalo(m: ReglaToma): string | null {
  const iv = intervaloDe(m);
  if (!iv) return null;
  const [uno, varios] = NOMBRE_UNIDAD[iv.unidad];
  return iv.cantidad === 1 ? `Cada ${uno}` : `Cada ${iv.cantidad} ${varios}`;
}

export const INTERVALO_MAXIMO = 365;

/** Lo que llega del formulario o del chat para "cada cierto tiempo". */
export type IntervaloEntrada = { cantidad: unknown; unidad: unknown; desde: unknown };

/**
 * Intervalo válido para guardar, o null si no hay (o no se entiende).
 * Cantidad entera 1..365, unidad conocida y "desde" una fecha real.
 */
export function normalizarIntervalo(entrada: IntervaloEntrada | null | undefined): Intervalo | null {
  if (!entrada) return null;
  const cantidad = typeof entrada.cantidad === "string" ? Number(entrada.cantidad) : entrada.cantidad;
  if (typeof cantidad !== "number" || !Number.isInteger(cantidad) || cantidad < 1 || cantidad > INTERVALO_MAXIMO) return null;
  if (!UNIDADES_INTERVALO.includes(entrada.unidad as UnidadIntervalo)) return null;
  if (typeof entrada.desde !== "string" || !FECHA.test(entrada.desde)) return null;
  const [a, m, d] = partes(entrada.desde);
  const f = new Date(Date.UTC(a, m - 1, d));
  if (f.getUTCFullYear() !== a || f.getUTCMonth() !== m - 1 || f.getUTCDate() !== d) return null;
  return { cantidad, unidad: entrada.unidad as UnidadIntervalo, desde: entrada.desde };
}

/** "Cada 2 meses desde el 15/03" (para el resumen del formulario). */
export function textoIntervaloDesde(iv: Intervalo): string {
  const base = textoIntervalo({ intervalo_cantidad: iv.cantidad, intervalo_unidad: iv.unidad, fecha_inicio: iv.desde })!;
  return `${base} desde el ${iv.desde.slice(8, 10)}/${iv.desde.slice(5, 7)}`;
}

const MESES_CORTOS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/** "hoy", "mañana" o "15 may" (año solo si no es el de `hoy`). */
export function fechaCercana(fecha: string, hoy: string): string {
  const dif = diasEntreFechas(hoy, fecha);
  if (dif === 0) return "hoy";
  if (dif === 1) return "mañana";
  const [a, m, d] = partes(fecha);
  return `${d} ${MESES_CORTOS[m - 1]}${a !== partes(hoy)[0] ? ` ${a}` : ""}`;
}

/** "Cada 2 meses · próxima: 15 may"; null si no es "cada cierto tiempo". */
export function resumenIntervalo(m: ReglaToma, hoy: string): string | null {
  const texto = textoIntervalo(m);
  if (!texto) return null;
  const proxima = proximaFecha(m, hoy);
  return proxima ? `${texto} · próxima: ${fechaCercana(proxima, hoy)}` : texto;
}

/**
 * Decisión del usuario (2026-12-05): una toma olvidada de un remedio que se
 * toma con MÁS de 10 días de diferencia se sigue viendo el día siguiente
 * (todo el día, no solo hasta las 00:30). Los de más seguido no: se
 * mezclarían con la toma siguiente.
 */
export const DIAS_MINIMOS_ESPACIADO = 10;

/** ¿Se toma con más de 10 días de diferencia? (meses cuentan como 28 días: el mes más corto). */
export function esEspaciado(m: ReglaToma): boolean {
  const iv = intervaloDe(m);
  if (!iv) return false;
  const dias = iv.unidad === "dias" ? iv.cantidad : iv.unidad === "semanas" ? 7 * iv.cantidad : 28 * iv.cantidad;
  return dias > DIAS_MINIMOS_ESPACIADO;
}
