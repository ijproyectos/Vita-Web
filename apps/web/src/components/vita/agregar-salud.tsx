"use client";

import { useState } from "react";
import { CLASE_INPUT_PILL } from "@/components/vita/edicion-lista";
import { cn } from "@/lib/utils";

// "Agregar condición / alergia": campo + "Agregar" + ejemplos "+ Asma". Lo usan
// la pantalla Condiciones y alergias (/app/condiciones) y la charla del
// onboarding, así se ve igual en los dos lados. Qué hace tocar un ejemplo lo
// decide quien lo usa (en la app llena el campo; en la charla lo agrega).
export type TipoSalud = "cond" | "alergias";

export const SUGERENCIAS_SALUD: Record<TipoSalud, string[]> = {
  cond: ["Hipertensión", "Diabetes tipo 2", "Hipotiroidismo", "Colesterol alto", "Asma", "Migraña"],
  alergias: ["Penicilina", "Aspirina", "Ibuprofeno", "Lactosa", "Frutos secos", "Mariscos"],
};

export function FormAgregarSalud({
  tipo,
  valor,
  onCambio,
  onAgregar,
  sugeridas,
  onSugerencia,
  deshabilitado,
  compacto = false,
  seleccionadas,
}: {
  tipo: TipoSalud;
  valor: string;
  onCambio: (v: string) => void;
  onAgregar: () => void;
  sugeridas: string[];
  onSugerencia: (s: string) => void;
  deshabilitado?: boolean;
  /** Versión chica para la charla del onboarding. */
  compacto?: boolean;
  /** Charla: los ejemplos se marcan en su lugar (✓) en vez de salir de la lista. */
  seleccionadas?: string[];
}) {
  const esCond = tipo === "cond";
  return (
    <div className={cn("bg-card shadow-card", compacto ? "rounded-[18px] p-3" : "rounded-[20px] p-4")}>
      <div className={compacto ? "px-1 text-[11px] font-extrabold uppercase tracking-[0.06em] text-subtle" : "eyebrow text-subtle"}>Agregar {esCond ? "condición" : "alergia"}</div>
      <form
        onSubmit={(ev) => {
          ev.preventDefault();
          onAgregar();
        }}
        className={cn("flex", compacto ? "mt-2 gap-2" : "mt-3 gap-[9px]")}
      >
        <input
          value={valor}
          onChange={(ev) => onCambio(ev.target.value)}
          placeholder={esCond ? "ej. Asma" : "ej. Ibuprofeno"}
          aria-label={esCond ? "Condición" : "Alergia"}
          className={cn(CLASE_INPUT_PILL, "min-w-0 flex-1", compacto ? "h-10 py-0 text-[13.5px]" : "py-3 text-[14px]")}
        />
        <button
          type="submit"
          disabled={deshabilitado || !valor.trim()}
          className={cn("rounded-full bg-primary font-bold text-primary-foreground disabled:opacity-60", compacto ? "h-10 px-4 text-[13px] shadow-cta-sm" : "px-5 text-[13.5px] shadow-cta")}
        >
          Agregar
        </button>
      </form>
      {sugeridas.length > 0 && (
        <div className={cn("flex flex-wrap", compacto ? "mt-2.5 gap-1.5" : "mt-[13px] gap-[7px]")}>
          {sugeridas.map((s) => {
            const marcada = seleccionadas?.includes(s) ?? false;
            return (
              <button
                key={s}
                type="button"
                aria-pressed={seleccionadas ? marcada : undefined}
                onClick={() => onSugerencia(s)}
                className={cn(
                  "rounded-lg border font-semibold transition-colors",
                  compacto ? "px-2 py-1 text-[12px]" : "px-2.5 py-1.5 text-[13px]",
                  marcada
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-foreground/[0.12] bg-card text-foreground/80 hover:border-foreground/30"
                )}
              >
                {marcada ? "✓" : "+"} {s}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/**
 * Versión de la charla del onboarding: lo agregado queda arriba (con × para
 * quitarlo) y se confirma todo junto con "Listo". Un texto escrito sin tocar
 * "Agregar" también se guarda al tocar "Listo".
 */
export function AgregarSaludCharla({
  tipo,
  onListo,
  onNinguna,
  onSaltear,
}: {
  tipo: TipoSalud;
  onListo: (items: string[]) => void;
  onNinguna: () => void;
  onSaltear: () => void;
}) {
  // Todo pasa dentro de la tarjeta: tocar un ejemplo lo marca (✓) en su lugar y
  // lo escrito se suma al final de la misma lista, ya marcado.
  const [marcadas, setMarcadas] = useState<string[]>([]);
  const [propias, setPropias] = useState<string[]>([]);
  const [valor, setValor] = useState("");
  const todas = [...SUGERENCIAS_SALUD[tipo], ...propias];
  const existe = (t: string) => todas.find((x) => x.toLowerCase() === t.toLowerCase());

  function alternar(item: string) {
    setMarcadas((prev) => (prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item]));
  }

  function sumar(texto: string) {
    const t = texto.trim().slice(0, 80);
    if (!t) return;
    const ya = existe(t);
    if (ya) {
      if (!marcadas.includes(ya)) alternar(ya);
      return;
    }
    setPropias((prev) => [...prev, t]);
    setMarcadas((prev) => [...prev, t]);
  }

  function listo() {
    const pendiente = valor.trim();
    const extra = pendiente && !existe(pendiente) ? [pendiente] : [];
    const ya = pendiente ? existe(pendiente) : undefined;
    const todos = [...marcadas, ...(ya && !marcadas.includes(ya) ? [ya] : []), ...extra];
    if (todos.length > 0) onListo(todos);
  }

  const hayAlgo = marcadas.length > 0 || valor.trim().length > 0;
  return (
    <div className="flex flex-col gap-2.5">
      <FormAgregarSalud
        tipo={tipo}
        valor={valor}
        onCambio={setValor}
        onAgregar={() => {
          sumar(valor);
          setValor("");
        }}
        sugeridas={todas}
        seleccionadas={marcadas}
        onSugerencia={alternar}
        compacto
      />
      <div className="flex flex-wrap gap-1.5">
        {hayAlgo ? (
          <button
            type="button"
            onClick={listo}
            className="h-10 flex-1 rounded-full bg-primary text-[13.5px] font-extrabold text-primary-foreground shadow-cta-sm"
          >
            Listo
          </button>
        ) : (
          <>
            <button type="button" onClick={onNinguna} className="h-10 flex-1 rounded-full border border-teal-line bg-card text-[13.5px] font-bold text-teal-deep">
              Ninguna
            </button>
            <button type="button" onClick={onSaltear} className="h-10 flex-1 rounded-full border border-teal-line bg-card text-[13.5px] font-bold text-teal-deep">
              Saltear
            </button>
          </>
        )}
      </div>
    </div>
  );
}
