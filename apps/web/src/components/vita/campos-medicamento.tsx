"use client";

import { useState, type ComponentProps, type ReactNode } from "react";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { VitaIcon } from "@/lib/vita-icons";
import { cn } from "@/lib/utils";
import {
  alternarDia,
  DIAS_CUANDO,
  fechaHoyAR,
  OPCIONES_HASTA,
  resumenCuando,
  type CuandoForm,
} from "@/lib/medicamentos/cuando";
import { INTERVALO_MAXIMO, type UnidadIntervalo } from "@/lib/medicamentos/frecuencia";
import { CONFIG_FORMA, FORMAS, resumenStock, type FormaMedicamento } from "@/lib/medicamentos/forma";
import { STOCK_MAXIMO } from "@/lib/inventario/tipos";

// Piezas compartidas por el alta y la edición de medicamento (V7): selector de
// forma, filas "Cuándo" y de stock, y sus hojas.

export function SelectForma({
  valor,
  onCambio,
  className,
}: {
  valor: FormaMedicamento;
  onCambio: (forma: FormaMedicamento) => void;
  className: string;
}) {
  return (
    <div className="relative">
      <select value={valor} onChange={(e) => onCambio(e.target.value as FormaMedicamento)} aria-label="Forma" className={cn("appearance-none pr-[34px]", className)}>
        {FORMAS.map((f) => (
          <option key={f.clave} value={f.clave}>
            {f.etiqueta}
          </option>
        ))}
      </select>
      <VitaIcon name="chevron-down" size={14} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-subtle" />
    </div>
  );
}

function ContenidoFila({ icono, titulo, resumen, alerta }: { icono: ComponentProps<typeof VitaIcon>["name"]; titulo: string; resumen: string; alerta?: boolean }) {
  return (
    <>
      <VitaIcon name={icono} size={17} className="shrink-0 text-subtle" />
      <span className="min-w-0 flex-1">
        <span className="eyebrow block text-subtle">{titulo}</span>
        <span className={cn("mt-[3px] block font-heading text-[14.5px] font-extrabold tracking-[-0.02em]", alerta && "text-chip-amber-ink")}>{resumen}</span>
      </span>
      <VitaIcon name="chevron-right" size={16} className="shrink-0 text-faint" />
    </>
  );
}

const CLASE_FILA =
  "flex w-full items-center gap-3 rounded-[var(--radius-item)] bg-card px-[18px] py-[15px] text-left shadow-item transition-transform active:scale-[0.99] motion-reduce:transition-none";

export function FilaCuando({ cuando, onClick }: { cuando: CuandoForm; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={CLASE_FILA}>
      <ContenidoFila icono="calendar" titulo="Cuándo" resumen={resumenCuando(cuando, fechaHoyAR())} />
    </button>
  );
}

/**
 * Fila de stock del alta y la edición: siempre se carga a mano (`onClick`).
 * Contar con foto vive en el medicamento ya guardado (no sale del formulario).
 */
export function FilaStock({
  forma,
  stock,
  consumoPorDia,
  onClick,
}: {
  forma: FormaMedicamento;
  stock: number | null;
  consumoPorDia: number;
  onClick: () => void;
}) {
  const titulo = CONFIG_FORMA[forma].tituloStock;
  if (!titulo) return null;
  const { texto, alerta } = resumenStock(forma, stock, consumoPorDia);
  return (
    <button type="button" onClick={onClick} className={CLASE_FILA}>
      <ContenidoFila icono="pill" titulo={titulo} resumen={texto} alerta={alerta} />
    </button>
  );
}

function Hoja({ abierto, onCerrar, children }: { abierto: boolean; onCerrar: () => void; children: ReactNode }) {
  return (
    <Sheet open={abierto} onOpenChange={(v) => !v && onCerrar()}>
      <SheetContent side="bottom" showCloseButton={false} className="max-h-[92%] gap-0 overflow-y-auto rounded-t-[28px] bg-card px-5 pb-[34px] pt-3.5 [scrollbar-width:none]">
        <div aria-hidden className="mx-auto mb-[18px] h-1 w-10 shrink-0 rounded bg-line" />
        {children}
      </SheetContent>
    </Sheet>
  );
}

const claseOpcion = (activa: boolean, compacto = false) =>
  compacto
    ? // Como los chips de la tarjeta de la charla (hora, momento): mismo verde.
      cn("font-extrabold transition-colors", activa ? "bg-primary text-primary-foreground" : "bg-secondary text-slate-brand")
    : cn(
        "font-bold transition-all motion-reduce:transition-none",
        activa ? "bg-ink text-background" : "bg-card text-slate-brand shadow-item"
      );

const CLASE_BOTON_LISTO =
  "mt-[22px] w-full rounded-full bg-primary py-[17px] font-heading text-[15px] font-extrabold tracking-[-0.01em] text-primary-foreground shadow-[0_3px_10px_color-mix(in_srgb,var(--primary)_35%,transparent)] active:scale-[0.98] motion-reduce:transform-none";

export function HojaCuando({
  abierto,
  valor,
  onCambio,
  onCerrar,
  titulo = "¿Cuándo lo toma?",
  conIntervalo = false,
}: {
  abierto: boolean;
  valor: CuandoForm;
  onCambio: (cuando: CuandoForm) => void;
  onCerrar: () => void;
  titulo?: string;
  /** Ofrecer "Cada cierto tiempo" (medicamentos; los monitoreos no lo tienen). */
  conIntervalo?: boolean;
}) {
  return (
    <Hoja abierto={abierto} onCerrar={onCerrar}>
      <SheetTitle className="font-heading text-[21px] font-extrabold tracking-[-0.02em]">{titulo}</SheetTitle>
      <SheetDescription className="sr-only">Elegí los días y hasta cuándo</SheetDescription>
      <CamposCuando valor={valor} onCambio={onCambio} conIntervalo={conIntervalo} />
      <button type="button" onClick={onCerrar} className={CLASE_BOTON_LISTO}>
        Listo
      </button>
    </Hoja>
  );
}

/**
 * Días ("Todos los días" / "Algunos días" / "Cada cierto tiempo") y "Hasta
 * cuándo". Lo usan la hoja "¿Cuándo lo toma?" de la app y, en versión
 * `compacto`, la tarjeta de remedios de la charla del onboarding: mismas
 * opciones y mismos textos en los dos lados.
 */
export function CamposCuando({
  valor,
  onCambio,
  conIntervalo = false,
  compacto = false,
}: {
  valor: CuandoForm;
  onCambio: (cuando: CuandoForm) => void;
  conIntervalo?: boolean;
  compacto?: boolean;
}) {
  const [algunos, setAlgunos] = useState(false);
  const cada = conIntervalo ? valor.cada ?? null : null;
  const mostrarDias = !cada && (algunos || valor.dias.length > 0);
  const opcion = compacto ? "h-[30px] rounded-full px-3 text-[12px]" : "rounded-full px-[17px] py-[11px] text-[13.5px]";
  const etiqueta = compacto ? "mb-1.5 px-1 text-[11px] font-extrabold uppercase tracking-[0.06em] text-subtle" : "eyebrow mb-2.5 text-subtle";

  return (
    <>
      <div className={cn(etiqueta, compacto ? "" : "mt-[18px]")}>Días</div>
      <div className={cn("flex flex-wrap", compacto ? "gap-1.5" : "gap-2")}>
        <button
          type="button"
          onClick={() => {
            setAlgunos(false);
            onCambio({ ...valor, dias: [], cada: null });
          }}
          className={cn(opcion, claseOpcion(!mostrarDias && !cada, compacto))}
        >
          Todos los días
        </button>
        <button
          type="button"
          onClick={() => {
            setAlgunos(true);
            if (cada) onCambio({ ...valor, cada: null });
          }}
          className={cn(opcion, claseOpcion(mostrarDias, compacto))}
        >
          Algunos días
        </button>
      </div>
      {conIntervalo && (
        <button
          type="button"
          onClick={() => {
            if (!cada) onCambio({ ...valor, dias: [], cada: { cantidad: 1, unidad: "meses", desde: fechaHoyAR() } });
          }}
          className={cn(compacto ? "mt-1.5 self-start" : "mt-2", opcion, claseOpcion(!!cada, compacto))}
        >
          Cada cierto tiempo
        </button>
      )}
      {cada && <CamposIntervalo valor={cada} onCambio={(nuevo) => onCambio({ ...valor, dias: [], cada: nuevo })} compacto={compacto} />}
      {mostrarDias && (
        <div className={cn("grid grid-cols-7", compacto ? "mt-2 gap-1" : "mt-3 gap-1.5")}>
          {DIAS_CUANDO.map((d) => (
            <button
              key={d.dia}
              type="button"
              aria-label={d.corto}
              aria-pressed={valor.dias.includes(d.dia)}
              onClick={() => onCambio({ ...valor, dias: alternarDia(valor.dias, d.dia) })}
              className={cn("aspect-square rounded-full p-0", compacto ? "text-[12px]" : "text-sm", claseOpcion(valor.dias.includes(d.dia), compacto))}
            >
              {d.letra}
            </button>
          ))}
        </div>
      )}

      <div className={cn(etiqueta, compacto ? "mt-3" : "mt-[22px]")}>Hasta cuándo</div>
      <div className={cn("flex flex-wrap", compacto ? "gap-1.5" : "gap-2")}>
        {OPCIONES_HASTA.map((o) => (
          <button
            key={String(o.valor)}
            type="button"
            onClick={() => onCambio({ ...valor, hasta: o.valor })}
            className={cn(opcion, claseOpcion(valor.hasta === o.valor, compacto))}
          >
            {o.etiqueta}
          </button>
        ))}
      </div>
      {valor.hasta === "fecha" && (
        <input
          type="date"
          value={valor.fechaElegida}
          min={fechaHoyAR()}
          aria-label="Fecha de fin"
          onChange={(e) => onCambio({ ...valor, fechaElegida: e.target.value })}
          className={cn(
            "w-full rounded-full border border-foreground/10 bg-card font-bold outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
            compacto ? "mt-2 px-3.5 py-2 text-[13px]" : "mt-3 px-[18px] py-[13px] text-[14.5px]"
          )}
        />
      )}
    </>
  );
}

const UNIDADES: { valor: UnidadIntervalo; uno: string; varios: string }[] = [
  { valor: "dias", uno: "Día", varios: "Días" },
  { valor: "semanas", uno: "Semana", varios: "Semanas" },
  { valor: "meses", uno: "Mes", varios: "Meses" },
];

const CLASE_PASO = "flex size-11 items-center justify-center rounded-full bg-card text-[20px] font-extrabold shadow-item disabled:opacity-40";

/** "Cada [N] [días|semanas|meses]" + la fecha de la primera toma (vitamina D cada 2 meses). */
function CamposIntervalo({
  valor,
  onCambio,
  compacto = false,
}: {
  valor: { cantidad: number; unidad: UnidadIntervalo; desde: string };
  onCambio: (v: { cantidad: number; unidad: UnidadIntervalo; desde: string }) => void;
  compacto?: boolean;
}) {
  const paso = compacto
    ? "flex size-[30px] items-center justify-center rounded-full bg-secondary text-[16px] font-extrabold text-slate-brand disabled:opacity-40"
    : CLASE_PASO;
  const cambiarCantidad = (n: number) => onCambio({ ...valor, cantidad: Math.min(INTERVALO_MAXIMO, Math.max(1, n)) });
  return (
    <div className={cn("flex flex-col rounded-[var(--radius-item)] bg-canvas", compacto ? "mt-2 gap-2 p-2.5" : "mt-3 gap-3 p-3.5")}>
      <div className="flex items-center gap-3">
        <span className={cn("font-bold", compacto ? "text-[13px]" : "text-[14px]")}>Cada</span>
        <button type="button" aria-label="Menos" disabled={valor.cantidad <= 1} onClick={() => cambiarCantidad(valor.cantidad - 1)} className={paso}>
          −
        </button>
        <span aria-live="polite" className={cn("min-w-8 text-center font-heading font-extrabold", compacto ? "text-[16px]" : "text-[20px]")}>
          {valor.cantidad}
        </span>
        <button
          type="button"
          aria-label="Más"
          disabled={valor.cantidad >= INTERVALO_MAXIMO}
          onClick={() => cambiarCantidad(valor.cantidad + 1)}
          className={paso}
        >
          +
        </button>
      </div>
      <div className={cn("flex flex-wrap", compacto ? "gap-1.5" : "gap-2")}>
        {UNIDADES.map((u) => (
          <button
            key={u.valor}
            type="button"
            aria-pressed={valor.unidad === u.valor}
            onClick={() => onCambio({ ...valor, unidad: u.valor })}
            className={cn(compacto ? "h-[30px] rounded-full px-3 text-[12px]" : "rounded-full px-[17px] py-[11px] text-[13.5px]", claseOpcion(valor.unidad === u.valor, compacto))}
          >
            {valor.cantidad === 1 ? u.uno : u.varios}
          </button>
        ))}
      </div>
      <label className="flex flex-col gap-1.5">
        <span className={compacto ? "px-1 text-[11px] font-extrabold uppercase tracking-[0.06em] text-subtle" : "eyebrow text-subtle"}>Primera toma</span>
        <input
          type="date"
          value={valor.desde}
          onChange={(e) => e.target.value && onCambio({ ...valor, desde: e.target.value })}
          className={cn("w-full rounded-full border border-foreground/10 bg-card font-bold outline-none focus-visible:ring-2 focus-visible:ring-primary/40", compacto ? "px-3.5 py-2 text-[13px]" : "px-[18px] py-[13px] text-[14.5px]")}
        />
      </label>
    </div>
  );
}

export function HojaCuantoQueda({
  abierto,
  forma,
  valor,
  onConfirmar,
  onCerrar,
}: {
  abierto: boolean;
  forma: FormaMedicamento;
  valor: number | null;
  onConfirmar: (stock: number) => void;
  onCerrar: () => void;
}) {
  return (
    <Hoja abierto={abierto} onCerrar={onCerrar}>
      <ContenidoCuanto forma={forma} valor={valor} onConfirmar={onConfirmar} />
    </Hoja>
  );
}

function ContenidoCuanto({ forma, valor, onConfirmar }: { forma: FormaMedicamento; valor: number | null; onConfirmar: (stock: number) => void }) {
  const [texto, setTexto] = useState(valor === null ? "" : String(valor).replace(".", ","));
  const numero = Number(texto.replace(",", "."));
  const valido = texto.trim() !== "" && Number.isFinite(numero) && numero >= 0 && numero <= STOCK_MAXIMO;
  const unidad = CONFIG_FORMA[forma].unidadStock;

  return (
    <>
      <SheetTitle className="font-heading text-[21px] font-extrabold tracking-[-0.02em]">Cuánto queda</SheetTitle>
      <SheetDescription className="sr-only">Escribí cuánto queda del medicamento</SheetDescription>
      <label className="mt-[18px] flex items-center gap-3 rounded-full border border-foreground/10 bg-card px-[18px] py-[13px]">
        <input
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          inputMode="decimal"
          aria-label={`Cuánto queda, en ${unidad}`}
          className="min-w-0 flex-1 bg-transparent text-[15.5px] font-bold outline-none"
        />
        <span className="text-sm font-bold text-subtle">{unidad}</span>
      </label>
      <button type="button" disabled={!valido} onClick={() => onConfirmar(numero)} className={cn(CLASE_BOTON_LISTO, !valido && "opacity-50")}>
        Listo
      </button>
    </>
  );
}
