// Precio de vita+. Módulo PURO y seguro para el cliente (sin Node ni server-only): lo usan la pantalla, las rutas,
// los términos y los tests. El servidor es la única fuente de verdad: el cliente nunca manda un monto.
//
// Un solo plan, mensual y en pesos argentinos ENTEROS (decisión del usuario, 2026-12-16).

/** "anual" ya no se vende: solo puede venir de una suscripción guardada antes. */
export type PlanVitaPlus = "anual" | "mensual";

export const PLAN_VITA_PLUS = {
  /** Cada cuántos meses cobra Mercado Pago (y cuántos meses de vita+ otorga cada cobro aprobado). */
  meses: 1,
  pesos: 8990,
  /** Texto de `reason` del preapproval (lo ve la persona en Mercado Pago). */
  razon: "vita+ mensual",
} as const;

export function esPlanVitaPlus(valor: unknown): valor is PlanVitaPlus {
  return valor === "anual" || valor === "mensual";
}

function conMiles(n: number): string {
  return String(Math.trunc(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

/** "$ 6.250" */
export function formatoPesos(pesos: number): string {
  return `$ ${conMiles(pesos)}`;
}

/** "$ 8.990 por mes" */
export function textoPrecioMensual(pesos: number = PLAN_VITA_PLUS.pesos): string {
  return `${formatoPesos(pesos)} por mes`;
}

export type EstadoSuscripcion = "none" | "pending" | "authorized" | "paused" | "cancelled";

/** Estado de vita+ de una cuenta tal como lo ve la UI. */
export interface EstadoVitaPlus {
  activo: boolean;
  /** ISO. Hasta cuándo tiene vita+ pago; null si nunca lo tuvo. */
  venceAt: string | null;
  plan: PlanVitaPlus | null;
  estado: EstadoSuscripcion;
  /** true si Mercado Pago va a seguir cobrando (suscripción autorizada). */
  renueva: boolean;
  /** true dentro de los 10 días del primer cobro, si no pidió ya el arrepentimiento (Res. 424/2020). */
  puedeArrepentirse: boolean;
  /** true = vita+ sin vencimiento (código admin); `venceAt` queda como referencia y no se muestra. */
  permanente: boolean;
  /** Por qué tiene vita+: pago, código plus (15 días) o código admin (sin vencimiento). */
  origen: "pago" | "codigo_plus" | "codigo_admin" | null;
}

export const ESTADO_SIN_VITA_PLUS: EstadoVitaPlus = {
  activo: false,
  venceAt: null,
  plan: null,
  estado: "none",
  renueva: false,
  puedeArrepentirse: false,
  permanente: false,
  origen: null,
};

/** "12 de noviembre de 2026" en hora argentina. */
export function fechaLarga(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("es-AR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "America/Argentina/Buenos_Aires",
  }).format(d);
}

// "¿Por qué te vas? · opcional" de Dar de baja (diseño). Claves = CHECK de la migración 059.
export const MOTIVOS_BAJA = [
  { clave: "caro", etiqueta: "Es caro" },
  { clave: "no_lo_uso", etiqueta: "No lo uso" },
  { clave: "otra_app", etiqueta: "Uso otra app" },
  { clave: "otro", etiqueta: "Otro" },
] as const;
export type MotivoBaja = (typeof MOTIVOS_BAJA)[number]["clave"];

export function esMotivoBaja(valor: unknown): valor is MotivoBaja {
  return MOTIVOS_BAJA.some((m) => m.clave === valor);
}
