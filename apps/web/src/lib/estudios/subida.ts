// Vista "Estudios" de Mi Salud: agrupa y filtra por la fecha de SUBIDA
// (`created_at`), siempre como día de calendario en Argentina. PURO.

import { diaYMes, fechaISOEnAR } from "@/lib/rutina/formato";
import type { Estudio } from "./tipos";

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

type ConSubida = Pick<Estudio, "created_at">;
type Parametro = string | string[] | undefined;

/** `mes` ("01".."12") solo tiene sentido con `anio`. */
export type Periodo = { anio: string | null; mes: string | null };
export type PeriodoDisponible = { anio: string; meses: string[] };
export type GrupoPorSubida<T> = { fecha: string; titulo: string; estudios: T[] };

export function fechaDeSubida(createdAt: string): string {
  return fechaISOEnAR(new Date(createdAt));
}

/** "2026-12-03" -> "3 de diciembre de 2026". */
export function fechaCompleta(fechaISO: string): string {
  const [anio, mes, dia] = fechaISO.split("-");
  return `${Number(dia)} de ${MESES[Number(mes) - 1]} de ${anio}`;
}

/** "2025-04-06" -> "06 abr 2025". */
export function fechaCortaConAnio(fechaISO: string): string {
  const { dia, mes } = diaYMes(fechaISO);
  return `${dia.padStart(2, "0")} ${mes.toLowerCase()} ${fechaISO.slice(0, 4)}`;
}

/** "12" -> "Diciembre". */
export function nombreDeMes(mes: string): string {
  const nombre = MESES[Number(mes) - 1];
  return nombre.charAt(0).toUpperCase() + nombre.slice(1);
}

const masNuevoPrimero = (a: string, b: string) => b.localeCompare(a);

/** Años y meses que tienen al menos un estudio subido, de más nuevo a más viejo. */
export function periodosDeSubida(estudios: ConSubida[]): PeriodoDisponible[] {
  const porAnio = new Map<string, Set<string>>();
  for (const e of estudios) {
    const [anio, mes] = fechaDeSubida(e.created_at).split("-");
    porAnio.set(anio, (porAnio.get(anio) ?? new Set()).add(mes));
  }
  return [...porAnio.keys()]
    .sort(masNuevoPrimero)
    .map((anio) => ({ anio, meses: [...porAnio.get(anio)!].sort(masNuevoPrimero) }));
}

const primero = (valor: Parametro) => (Array.isArray(valor) ? valor[0] : valor);

/** Query params -> filtro. Lo que no coincida con un período con estudios se ignora. */
export function leerPeriodo(disponibles: PeriodoDisponible[], params: { anio?: Parametro; mes?: Parametro }): Periodo {
  const anio = disponibles.find((p) => p.anio === primero(params.anio));
  if (!anio) return { anio: null, mes: null };
  const mes = anio.meses.find((m) => m === primero(params.mes)) ?? null;
  return { anio: anio.anio, mes };
}

/** Un grupo por día de subida (más nuevo primero); dentro del día, la subida más nueva primero. */
export function agruparPorSubida<T extends ConSubida>(estudios: T[], periodo: Periodo): GrupoPorSubida<T>[] {
  const prefijo = [periodo.anio, periodo.mes].filter(Boolean).join("-");
  const ordenados = [...estudios].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  const grupos: GrupoPorSubida<T>[] = [];
  for (const e of ordenados) {
    const fecha = fechaDeSubida(e.created_at);
    if (!fecha.startsWith(prefijo)) continue;
    const ultimo = grupos.at(-1);
    if (ultimo?.fecha === fecha) ultimo.estudios.push(e);
    else grupos.push({ fecha, titulo: fechaCompleta(fecha), estudios: [e] });
  }
  return grupos;
}

/** La fecha del estudio para la tarjeta, solo si existe y no es el día en que se subió. */
export function fechaDeEstudioAMostrar(e: Pick<Estudio, "fecha" | "created_at">): string | null {
  if (!e.fecha || e.fecha === fechaDeSubida(e.created_at)) return null;
  return fechaCortaConAnio(e.fecha);
}

export function hrefEstudios({ anio, mes }: Periodo): string {
  const params = new URLSearchParams({ f: "estudio" });
  if (anio) params.set("anio", anio);
  if (anio && mes) params.set("mes", mes);
  return `/app/mi-salud?${params}`;
}
