"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import type { MedicoEstudio, ValorEstudio } from "@/lib/estudios/tipos";

// Resultados de un estudio, de a POR_PAGINA: un laboratorio completo trae 40 o
// más valores y en una sola lista no se encuentra nada. Lo usan la revisión
// antes de guardar y el detalle del estudio.
const POR_PAGINA = 8;

function numero(n: number): string {
  return new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 }).format(n);
}

// Solo lo que la extracción devolvió: nunca se completa un rango propio.
function textoRango(v: ValorEstudio): string | null {
  if (v.rango_texto) return v.rango_texto;
  const min = v.rango_min ?? null;
  const max = v.rango_max ?? null;
  if (min !== null && max !== null) return `${numero(min)} – ${numero(max)}`;
  if (min !== null) return `desde ${numero(min)}`;
  if (max !== null) return `hasta ${numero(max)}`;
  return null;
}

export function ResultadosEstudio({ valores }: { valores: ValorEstudio[] }) {
  const [pagina, setPagina] = useState(0);
  if (valores.length === 0) return null;
  const paginas = Math.ceil(valores.length / POR_PAGINA);
  const actual = Math.min(pagina, paginas - 1);
  const desde = actual * POR_PAGINA;
  const visibles = valores.slice(desde, desde + POR_PAGINA);
  const fueraDeRango = valores.filter((v) => v.estado === "alto" || v.estado === "bajo").length;

  return (
    <div className="mt-3">
      <div className="flex items-baseline justify-between gap-2">
        <div className="eyebrow text-subtle">Resultados · {valores.length}</div>
        {fueraDeRango > 0 && (
          <div className="text-[11.5px] font-bold text-destructive">
            {fueraDeRango === 1 ? "1 fuera de rango" : `${fueraDeRango} fuera de rango`}
          </div>
        )}
      </div>
      <div className="mt-1 border-t border-line-soft">
        {visibles.map((v, i) => {
          const rango = textoRango(v);
          const fuera = v.estado === "alto" || v.estado === "bajo";
          return (
            <div key={`${v.nombre}-${desde + i}`} className="flex items-center gap-2.5 border-b border-line-soft py-[11px]">
              <div className="min-w-0 flex-1">
                <div className="text-[13.5px] font-bold">{v.nombre}</div>
                {rango && <div className="mt-px text-[11px] font-medium tabular-nums text-subtle">Normal: {rango}</div>}
              </div>
              {fuera && (
                <span className="rounded-full bg-destructive/10 px-2 py-[3px] text-[10.5px] font-extrabold text-destructive">
                  {v.estado === "alto" ? "Alto" : "Bajo"}
                </span>
              )}
              <div className={cn("shrink-0 whitespace-nowrap text-sm font-extrabold tabular-nums", fuera && "text-destructive")}>
                {v.valor} {v.unidad && <span className="text-[11px] font-semibold text-subtle">{v.unidad}</span>}
              </div>
            </div>
          );
        })}
      </div>
      {paginas > 1 && (
        <div className="mt-2.5 flex items-center justify-between">
          <button
            type="button"
            onClick={() => setPagina(actual - 1)}
            disabled={actual === 0}
            className="rounded-full px-3 py-1.5 text-[12.5px] font-bold text-teal-deep disabled:text-faint"
          >
            Anterior
          </button>
          <div className="text-[12px] font-semibold tabular-nums text-subtle">
            {desde + 1}–{desde + visibles.length} de {valores.length}
          </div>
          <button
            type="button"
            onClick={() => setPagina(actual + 1)}
            disabled={actual === paginas - 1}
            className="rounded-full px-3 py-1.5 text-[12.5px] font-bold text-teal-deep disabled:text-faint"
          >
            Siguiente
          </button>
        </div>
      )}
    </div>
  );
}

// Quién firma o pide el estudio, compacto: va arriba, junto al nombre y la fecha.
export function MedicosEstudio({ medicos, className }: { medicos: MedicoEstudio[] | null | undefined; className?: string }) {
  if (!medicos || medicos.length === 0) return null;
  return (
    <ul className={cn("flex flex-col gap-0.5", className)}>
      {medicos.map((m, i) => (
        <li key={`${m.nombre}-${i}`} className="text-[12.5px] font-semibold text-slate-brand">
          {m.nombre}
          {m.matricula && <span className="font-medium tabular-nums text-subtle"> · {m.matricula}</span>}
        </li>
      ))}
    </ul>
  );
}
