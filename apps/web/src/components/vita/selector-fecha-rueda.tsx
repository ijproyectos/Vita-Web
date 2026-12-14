"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { aniosRueda, diasDelMes, MESES } from "@/lib/onboarding/rueda-fecha";
import { cn } from "@/lib/utils";

// Selector de fecha tipo rueda (Día / Mes / Año), como el de los celulares:
// se desliza cada columna y la fila del medio es la elegida. Pensado para la
// fecha de nacimiento, donde un calendario obliga a pasar decenas de años.
// Con teclado: flechas arriba/abajo en cada columna. Sin estado del servidor:
// avisa con onConfirmar(dia, mes, anio).
const FILA = 40;
const VISIBLES = 5; // filas a la vista; la del medio es la elegida

export function SelectorFechaRueda({
  anioActual,
  inicial,
  textoBoton = "Listo",
  onConfirmar,
}: {
  anioActual: number;
  inicial: { dia: number; mes: number; anio: number };
  textoBoton?: string;
  onConfirmar: (dia: number, mes: number, anio: number) => void;
}) {
  const anios = aniosRueda(anioActual);
  const [anio, setAnio] = useState(() => Math.min(Math.max(inicial.anio, anios[0]), anioActual));
  const [mes, setMes] = useState(inicial.mes);
  const [diaElegido, setDia] = useState(inicial.dia);
  const totalDias = diasDelMes(anio, mes);
  // Si el mes nuevo es más corto (31 -> febrero), el día queda en el último.
  const dia = Math.min(diaElegido, totalDias);
  const dias = Array.from({ length: totalDias }, (_, i) => String(i + 1));

  return (
    <div className="rounded-[var(--radius-item)] bg-card p-3 shadow-card">
      <div className="relative flex gap-1">
        {/* Banda de la fila elegida, detrás de las tres columnas. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 rounded-[12px] bg-persona-1-tint"
          style={{ top: FILA * Math.floor(VISIBLES / 2), height: FILA }}
        />
        <Rueda etiqueta="Día" items={dias} indice={dia - 1} onCambio={(i) => setDia(i + 1)} className="w-[56px]" />
        <Rueda etiqueta="Mes" items={MESES} indice={mes - 1} onCambio={(i) => setMes(i + 1)} className="flex-1" />
        <Rueda etiqueta="Año" items={anios.map(String)} indice={anios.indexOf(anio)} onCambio={(i) => setAnio(anios[i])} className="w-[76px]" />
      </div>
      <button
        type="button"
        onClick={() => onConfirmar(dia, mes, anio)}
        className="mt-3 h-12 w-full rounded-full bg-primary text-[15px] font-extrabold text-primary-foreground shadow-cta"
      >
        {textoBoton}
      </button>
    </div>
  );
}

function Rueda({
  etiqueta,
  items,
  indice,
  onCambio,
  className,
}: {
  etiqueta: string;
  items: readonly string[];
  indice: number;
  onCambio: (i: number) => void;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Índice en el que quedó la rueda por el scroll del usuario: si el padre
  // pide otro (ej. el día se ajustó al mes), se mueve la rueda hasta ahí.
  const asentado = useRef(-1);
  const espera = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    const el = ref.current;
    if (!el || asentado.current === indice) return;
    el.scrollTop = indice * FILA;
    asentado.current = indice;
  }, [indice]);

  useEffect(() => () => clearTimeout(espera.current), []);

  function alDeslizar() {
    clearTimeout(espera.current);
    espera.current = setTimeout(() => {
      const el = ref.current;
      if (!el) return;
      const i = Math.max(0, Math.min(items.length - 1, Math.round(el.scrollTop / FILA)));
      asentado.current = i;
      if (i !== indice) onCambio(i);
    }, 90);
  }

  function ir(i: number) {
    const destino = Math.max(0, Math.min(items.length - 1, i));
    ref.current?.scrollTo({ top: destino * FILA, behavior: "smooth" });
  }

  function alTeclado(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      ir(indice + 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      ir(indice - 1);
    }
  }

  const relleno = FILA * Math.floor(VISIBLES / 2);
  return (
    <div
      ref={ref}
      role="spinbutton"
      tabIndex={0}
      aria-label={etiqueta}
      aria-valuetext={items[indice]}
      aria-valuenow={indice + 1}
      aria-valuemin={1}
      aria-valuemax={items.length}
      onScroll={alDeslizar}
      onKeyDown={alTeclado}
      className={cn(
        "relative snap-y snap-mandatory overflow-y-scroll overscroll-contain rounded-[12px] outline-none [scrollbar-width:none] focus-visible:ring-2 focus-visible:ring-primary [&::-webkit-scrollbar]:hidden",
        className
      )}
      style={{
        height: FILA * VISIBLES,
        maskImage: "linear-gradient(to bottom, transparent, black 30%, black 70%, transparent)",
      }}
    >
      <div style={{ height: relleno }} />
      {items.map((texto, i) => (
        <button
          key={texto}
          type="button"
          tabIndex={-1}
          onClick={() => ir(i)}
          className={cn(
            "flex w-full snap-center items-center justify-center font-heading tabular-nums transition-colors",
            i === indice ? "text-[18px] font-extrabold text-ink" : "text-[16px] font-semibold text-slate-brand"
          )}
          style={{ height: FILA }}
        >
          {texto}
        </button>
      ))}
      <div style={{ height: relleno }} />
    </div>
  );
}
