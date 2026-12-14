"use client";

import { useEffect, useRef, useState } from "react";
import { CampoMedicamento } from "@/components/vita/campo-medicamento";
import { SelectForma } from "@/components/vita/campos-medicamento";
import { ChipsMomento, PasoHora } from "@/components/vita/hora-momento";
import { VitaIcon } from "@/lib/vita-icons";
import { cn } from "@/lib/utils";
import { separarDosis } from "@/lib/inventario/tipos";
import { momentoDelDia } from "@/lib/rutina/momento";
import { MOMENTOS_SELECTOR } from "@/lib/medicamentos/comidas";
import { CONFIG_FORMA, frecuenciaDeTomas, type FormaMedicamento } from "@/lib/medicamentos/forma";
import { alternarDia, resumenCuando, CUANDO_INICIAL, DIAS_CUANDO, fechaFinDe, fechaHoyAR, OPCIONES_HASTA, type CuandoForm } from "@/lib/medicamentos/cuando";
import type { EstadoAccion } from "@/lib/acciones";
import { MAX_HORAS_MED, siguienteHoraMed, textoVeces } from "./medicamento-guiado";

// Alta de un remedio DENTRO de la charla: los mismos datos que "Agregar
// medicamento" (catálogo, droga, dosis, forma, horarios, días, hasta cuándo),
// pero en una tarjeta chica y todo en el lugar: nada abre hojas ni pantallas.
// Guarda con la misma función que la app (crearMedicamentoCharlaAction ->
// altaDesdeFormulario). La cantidad por toma y el stock quedan para la app.

const HASTA_CHARLA = OPCIONES_HASTA.filter((o) => o.valor !== "fecha" && o.valor !== 1);
const CLASE_CAMPO =
  "h-10 w-full rounded-full border border-foreground/10 bg-canvas px-3.5 text-[13.5px] font-semibold outline-none placeholder:font-medium placeholder:text-faint focus-visible:ring-2 focus-visible:ring-primary/40";

export type RemedioGuardado = { titulo: string; horas: string[] };

export function TarjetaRemedioCharla({
  accion,
  personaId,
  etiquetaGuardar,
  onGuardado,
  onCancelar,
}: {
  accion: (prev: EstadoAccion, fd: FormData) => Promise<EstadoAccion>;
  personaId?: string;
  etiquetaGuardar: string;
  onGuardado: (r: RemedioGuardado) => void;
  onCancelar: () => void;
}) {
  const [nombre, setNombre] = useState("");
  const [droga, setDroga] = useState("");
  const [dosisTexto, setDosisTexto] = useState("");
  const [forma, setForma] = useState<FormaMedicamento>("pastilla");
  const [horas, setHoras] = useState<string[]>([MOMENTOS_SELECTOR[0].hora]);
  const [activa, setActiva] = useState(0);
  const [cuando, setCuando] = useState<CuandoForm>(CUANDO_INICIAL);
  const [verCuando, setVerCuando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const raiz = useRef<HTMLDivElement>(null);

  // La tarjeta crece al sumar horarios: el botón no puede quedar tapado por la barra de abajo.
  useEffect(() => {
    if (horas.length > 1) raiz.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [horas.length]);

  const hora = horas[activa];
  const repetidas = new Set(horas).size !== horas.length;
  const puedeGuardar = nombre.trim() !== "" && !repetidas && !guardando;
  const cambiarHora = (nueva: string) => setHoras((h) => h.map((x, i) => (i === activa ? nueva : x)));

  function agregarHora() {
    setHoras((h) => [...h, siguienteHoraMed(h)]);
    setActiva(horas.length);
  }

  function quitarHora(i: number) {
    setHoras((h) => h.filter((_, k) => k !== i));
    setActiva((a) => (a >= i && a > 0 ? a - 1 : a));
  }

  async function guardar() {
    if (!puedeGuardar) return;
    const ordenadas = [...horas].sort();
    const dosis = separarDosis(dosisTexto);
    const fd = new FormData();
    if (personaId) fd.set("personaId", personaId);
    fd.set("nombre", nombre.trim());
    fd.set("droga", droga.trim());
    fd.set("dosis", dosis.valor);
    fd.set("unidad", dosis.unidad ?? "mg");
    fd.set("forma", forma);
    fd.set("frecuencia", frecuenciaDeTomas(ordenadas.length));
    fd.set("fechaFin", fechaFinDe(cuando, fechaHoyAR()) ?? "");
    for (const d of cuando.dias) fd.append("dia", d);
    for (const h of ordenadas) {
      fd.append("tomaHora", h);
      fd.append("tomaComida", "no-importa");
      fd.append("tomaIndicacion", "");
      fd.append("tomaCantidad", String(CONFIG_FORMA[forma].porDefecto));
    }
    setGuardando(true);
    setError(null);
    const r = await accion({ status: "idle" }, fd).catch(() => ({ status: "error", message: "Revisá tu conexión y probá de nuevo." }) as const);
    setGuardando(false);
    if (r.status === "error") {
      setError(r.message);
      return;
    }
    const titulo = dosis.valor ? `${nombre.trim()} ${dosis.valor} ${dosis.unidad ?? ""}`.trim() : nombre.trim();
    onGuardado({ titulo, horas: ordenadas });
  }

  return (
    <div ref={raiz} className="flex flex-col gap-3 rounded-[18px] bg-card p-3.5 shadow-card">
      <div>
        <Etiqueta>Remedio</Etiqueta>
        <CampoMedicamento
          value={nombre}
          onChange={setNombre}
          onElegir={(e) => {
            setNombre(e.nombre);
            if (e.origen === "lista" || !droga.trim()) setDroga(e.droga ?? "");
          }}
          placeholder="Losartán, Metformina…"
          ariaLabel="Nombre del medicamento"
        />
        {droga && <p className="mt-1 px-1 text-[11.5px] font-medium text-subtle">Droga: {droga}</p>}
        <div className="mt-2 flex gap-2">
          <input
            value={dosisTexto}
            onChange={(e) => setDosisTexto(e.target.value)}
            placeholder={CONFIG_FORMA[forma].placeholderDosis}
            aria-label="Dosis"
            autoComplete="off"
            className={cn(CLASE_CAMPO, "min-w-0 flex-1")}
          />
          <div className="w-[118px] shrink-0">
            <SelectForma valor={forma} onCambio={setForma} className={cn(CLASE_CAMPO, "font-bold")} />
          </div>
        </div>
      </div>

      <div>
        <Etiqueta>¿A qué hora?</Etiqueta>
        <div className="flex flex-wrap gap-1.5">
          {horas.map((h, i) => (
            <span
              key={i}
              className={cn(
                "inline-flex items-center rounded-full text-[12.5px] font-extrabold tabular-nums",
                i === activa ? "bg-primary text-primary-foreground" : "bg-secondary text-slate-brand"
              )}
            >
              <button type="button" aria-pressed={i === activa} onClick={() => setActiva(i)} className={cn("py-1.5 pl-3", horas.length > 1 ? "pr-1" : "pr-3")}>
                {h}
              </button>
              {horas.length > 1 && (
                <button type="button" aria-label={`Quitar las ${h}`} onClick={() => quitarHora(i)} className="py-1.5 pl-1 pr-2.5">
                  <VitaIcon name="close" size={10} strokeWidth={3} />
                </button>
              )}
            </span>
          ))}
          {horas.length < MAX_HORAS_MED && (
            <button
              type="button"
              onClick={agregarHora}
              className="inline-flex items-center gap-1 rounded-full border border-dashed border-primary/45 px-3 py-1.5 text-[12.5px] font-extrabold text-teal-deep"
            >
              <VitaIcon name="plus" size={11} strokeWidth={2.8} />
              Otro horario
            </button>
          )}
        </div>
        <div className="mt-2.5">
          <ChipsMomento momento={momentoDelDia(hora)} onElegir={(_, sugerida) => cambiarHora(sugerida)} compacto />
        </div>
        <div className="mt-2">
          <PasoHora hora={hora} onCambio={cambiarHora} compacto />
        </div>
        <p className={cn("mt-1.5 px-1 text-[11.5px] font-semibold", repetidas ? "text-destructive" : "text-subtle")} aria-live="polite">
          {repetidas ? "Hay dos a la misma hora" : textoVeces(horas.length)}
        </p>
      </div>

      {verCuando ? (
        <>
      <div>
          <Etiqueta>¿Qué días?</Etiqueta>
          <div className="flex gap-1">
            <Chip activo={cuando.dias.length === 0} onClick={() => setCuando((c) => ({ ...c, dias: [] }))} className="px-2.5">
              Todos
            </Chip>
            {DIAS_CUANDO.map((d) => (
              <Chip
                key={d.dia}
                activo={cuando.dias.includes(d.dia)}
                onClick={() => setCuando((c) => ({ ...c, dias: alternarDia(c.dias, d.dia) }))}
                aria-label={d.corto}
                className="w-[29px] px-0"
              >
                {d.letra}
              </Chip>
            ))}
          </div>
        </div>
  
        <div>
          <Etiqueta>¿Hasta cuándo?</Etiqueta>
          <div className="flex flex-wrap gap-1">
            {HASTA_CHARLA.map((o) => (
              <Chip key={String(o.valor)} activo={cuando.hasta === o.valor} onClick={() => setCuando((c) => ({ ...c, hasta: o.valor }))} className="px-2.5">
                {o.etiqueta}
              </Chip>
            ))}
          </div>
        </div>
        </>
      ) : (
        <button
          type="button"
          onClick={() => setVerCuando(true)}
          className="flex items-center gap-2 rounded-[12px] bg-secondary px-3 py-2 text-left"
        >
          <VitaIcon name="calendar" size={14} className="shrink-0 text-subtle" />
          <span className="min-w-0 flex-1 truncate text-[12.5px] font-bold text-slate-brand">{cuando.dias.length === 0 && cuando.hasta === "siempre" ? "Todos los días, siempre" : resumenCuando(cuando, fechaHoyAR())}</span>
          <span className="text-[12px] font-extrabold text-teal-deep">Cambiar</span>
        </button>
      )}

      {error && (
        <p role="alert" className="rounded-[12px] bg-destructive/10 px-3 py-2 text-[12.5px] font-semibold text-destructive">
          No se pudo guardar: {error}
        </p>
      )}

      <div className="flex items-center gap-2">
        <button type="button" onClick={onCancelar} className="h-10 rounded-full px-3.5 text-[13px] font-bold text-slate-brand">
          Cancelar
        </button>
        <button
          type="button"
          onClick={() => void guardar()}
          disabled={!puedeGuardar}
          className="h-10 flex-1 rounded-full bg-primary text-[13.5px] font-extrabold text-primary-foreground shadow-cta-sm disabled:bg-secondary disabled:text-subtle disabled:shadow-none"
        >
          {guardando ? "Guardando…" : etiquetaGuardar}
        </button>
      </div>
    </div>
  );
}

function Etiqueta({ children }: { children: React.ReactNode }) {
  return <div className="mb-1.5 px-1 text-[11px] font-extrabold uppercase tracking-[0.06em] text-subtle">{children}</div>;
}

function Chip({
  activo,
  onClick,
  className,
  children,
  ...resto
}: { activo: boolean; onClick: () => void; className?: string; children: React.ReactNode } & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "onClick">) {
  return (
    <button
      type="button"
      aria-pressed={activo}
      onClick={onClick}
      className={cn(
        "h-[30px] rounded-full text-[12px] font-extrabold transition-colors",
        activo ? "bg-primary text-primary-foreground" : "bg-secondary text-slate-brand",
        className
      )}
      {...resto}
    >
      {children}
    </button>
  );
}
