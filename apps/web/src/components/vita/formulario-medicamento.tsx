"use client";

import { useActionState, useRef, useState } from "react";
import type { EstadoAccion } from "@/lib/acciones";
import { useVolver } from "@/lib/navegacion/rastreador";
import { ErrorGuardarSheet } from "@/components/vita/error-guardar-sheet";
import { EditorTomas } from "@/components/vita/editor-tomas";
import { CampoMedicamento } from "@/components/vita/campo-medicamento";
import { sugerirSeparacion } from "@/lib/medicamentos/nombre-largo";
import { cn } from "@/lib/utils";
import { separarDosis } from "@/lib/inventario/tipos";
import { FilaCuando, FilaStock, HojaCuando, HojaCuantoQueda, SelectForma } from "@/components/vita/campos-medicamento";
import { ajustarTomas, type TomaForm } from "@/lib/medicamentos/comidas";
import { CUANDO_INICIAL, fechaFinDe, fechaHoyAR, type CuandoForm } from "@/lib/medicamentos/cuando";
import {
  CONFIG_FORMA,
  consumoDeToma,
  frecuenciaDeTomas,
  type FormaMedicamento,
} from "@/lib/medicamentos/forma";

// Formulario de alta de medicamento (V7): nombre, dosis y forma, "Horarios"
// (una tarjeta por toma con su cantidad), "Cuándo" y stock. Lo comparten el
// alta propia/familiar y la del cuidador; cada una aporta su Server Action.


export type InicialMedicamento = {
  nombre: string;
  dosis: string;
  unidad: string;
  /** Stock contado por foto en "Mis pastillas"; "" si no viene de ahí. */
  stockInicial: string;
  pastillasPorToma: string;
};

const ETIQUETA_DIA: Record<string, string> = {
  lunes: "lunes",
  martes: "martes",
  miercoles: "miércoles",
  jueves: "jueves",
  viernes: "viernes",
  sabado: "sábado",
  domingo: "domingo",
};

export function FormularioMedicamento({
  accion,
  inicial,
  etiquetaGuardar,
  onExito,
  volverA = "/app/rutina",
  mostrarStock = false,
  enCharla = false,
  onCancelar,
  camposOcultos,
}: {
  accion: (prev: EstadoAccion, formData: FormData) => Promise<EstadoAccion>;
  inicial?: InicialMedicamento;
  etiquetaGuardar: string;
  /** Recibe lo que se mandó (la charla arma con eso su resumen). */
  onExito?: (formData: FormData) => void;
  /**
   * Dentro de la charla del onboarding: tarjeta con los botones al pie (no
   * fijos abajo de la pantalla) y "Cancelar" en lugar de "Atrás".
   */
  enCharla?: boolean;
  onCancelar?: () => void;
  /** Campos ocultos extra (p. ej. personaId en la charla). */
  camposOcultos?: Record<string, string>;
  /** Destino de Cancelar/Descartar sin historial dentro de la app. */
  volverA?: string;
  /**
   * Muestra la fila de stock (solo para el perfil activo, no para el alta del
   * cuidador). Acá se carga a mano: contar con foto se hace desde el
   * medicamento ya guardado, porque salir a otra pantalla perdía lo cargado.
   */
  mostrarStock?: boolean;
}) {
  const volverPagina = useVolver(volverA);
  const volver = () => (onCancelar ? onCancelar() : volverPagina());
  const [nombre, setNombre] = useState(inicial?.nombre ?? "");
  const [droga, setDroga] = useState("");
  const [dosisTexto, setDosisTexto] = useState(
    inicial?.dosis ? `${inicial.dosis} ${inicial.unidad}`.trim() : ""
  );
  const [forma, setForma] = useState<FormaMedicamento>("pastilla");
  const [tomas, setTomas] = useState<TomaForm[]>(() => {
    const porToma = Number(inicial?.pastillasPorToma);
    const valida = porToma >= CONFIG_FORMA.pastilla.minimo && porToma <= CONFIG_FORMA.pastilla.maximo;
    return ajustarTomas([], 1).map((t) => ({ ...t, cantidad: valida ? porToma : CONFIG_FORMA.pastilla.porDefecto }));
  });
  const [cuando, setCuando] = useState<CuandoForm>(CUANDO_INICIAL);
  const [hojaCuando, setHojaCuando] = useState(false);
  const [hojaStock, setHojaStock] = useState(false);
  const [stock, setStock] = useState<number | null>(inicial?.stockInicial ? Number(inicial.stockInicial) : null);

  async function ejecutar(prev: EstadoAccion, formData: FormData): Promise<EstadoAccion> {
    const resultado = await accion(prev, formData);
    if (resultado.status === "success") onExito?.(formData);
    return resultado;
  }

  const [estado, formAction, pendiente] = useActionState(ejecutar, { status: "idle" } as EstadoAccion);
  const formRef = useRef<HTMLFormElement>(null);
  const [ocultoPara, setOcultoPara] = useState<EstadoAccion | null>(null);

  const horas = tomas.map((t) => t.hora);
  const repetidas = new Set(horas).size !== horas.length;
  const fechaFin = fechaFinDe(cuando, fechaHoyAR());
  const puedeGuardar = nombre.trim() !== "" && !repetidas && (cuando.hasta !== "fecha" || fechaFin !== null);
  const config = CONFIG_FORMA[forma];
  const consumoPorDia =
    tomas.reduce((total, t) => total + consumoDeToma(forma, t.cantidad ?? config.porDefecto), 0) *
    (cuando.dias.length > 0 ? cuando.dias.length / 7 : 1);

  // "500 mg" -> dosis "500" + unidad "mg"; si no se entiende la unidad queda el texto entero.
  const dosis = separarDosis(dosisTexto);
  const dosisEnviada = dosis.valor;
  const unidadEnviada = dosis.unidad ?? inicial?.unidad ?? "mg";

  // "Losartan 500mg los martes a las 21hs" en Nombre: se ofrece separarlo (nunca solo).
  const sugerencia = sugerirSeparacion(nombre);
  function separar() {
    if (!sugerencia) return;
    setNombre(sugerencia.nombre);
    if (sugerencia.dosis && !dosisTexto.trim()) setDosisTexto(sugerencia.dosis);
    if (sugerencia.dias.length > 0) setCuando((c) => ({ ...c, dias: sugerencia.dias }));
    const hora = sugerencia.hora;
    if (hora && tomas.length === 1) setTomas((prev) => [{ ...prev[0], hora }]);
  }

  // Otra forma es otra unidad: las cantidades y el stock cargados dejan de valer.
  function cambiarForma(nueva: FormaMedicamento) {
    if (nueva === forma) return;
    setForma(nueva);
    setStock(null);
    setTomas((prev) => prev.map((t) => ({ ...t, cantidad: CONFIG_FORMA[nueva].porDefecto })));
  }


  return (
    <form
      ref={formRef}
      action={formAction}
      className={cn("flex flex-col gap-[22px]", enCharla ? "rounded-[20px] bg-card p-4 shadow-card" : "pb-24")}
    >
      {camposOcultos &&
        Object.entries(camposOcultos).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <input type="hidden" name="forma" value={forma} />
      <input type="hidden" name="frecuencia" value={frecuenciaDeTomas(tomas.length)} />
      <input type="hidden" name="fechaFin" value={fechaFin ?? ""} />
      {cuando.dias.map((d) => (
        <input key={d} type="hidden" name="dia" value={d} />
      ))}
      {stock !== null && (
        <>
          <input type="hidden" name="stockInicial" value={stock} />
          <input type="hidden" name="pastillasPorToma" value={inicial?.pastillasPorToma || "1"} />
        </>
      )}

      <div>
        <Etiqueta text="Nombre" />
        <div className="mt-3.5">
          <CampoMedicamento
            name="nombre"
            value={nombre}
            onChange={setNombre}
            onElegir={(e) => {
              setNombre(e.nombre);
              // Escribir la marca no pisa una droga que la persona ya escribió.
              if (e.origen === "lista" || !droga.trim()) setDroga(e.droga ?? "");
            }}
            placeholder="Ibupirac, Metformina…"
            ariaLabel="Nombre del medicamento"
          />
        </div>
        {sugerencia && (
          <div className="mt-3 flex items-center gap-3 rounded-[var(--radius-item)] bg-persona-1-tint px-4 py-3">
            <div className="min-w-0 flex-1 text-[12.5px] font-medium leading-snug text-slate-brand">
              <span className="font-bold text-foreground">¿Lo separo?</span> El nombre quedaría{" "}
              <span className="font-bold text-foreground">{sugerencia.nombre}</span>
              {[
                sugerencia.dosis && `dosis ${sugerencia.dosis}`,
                sugerencia.dias.length > 0 && `días: ${sugerencia.dias.map((d) => ETIQUETA_DIA[d]).join(", ")}`,
                sugerencia.hora && tomas.length === 1 && `a las ${sugerencia.hora}`,
              ]
                .filter(Boolean)
                .map((t) => ` · ${t}`)
                .join("")}
              .
            </div>
            <button type="button" onClick={separar} className="shrink-0 rounded-full bg-primary px-4 py-2 text-[13px] font-bold text-primary-foreground">
              Separar
            </button>
          </div>
        )}
        {/* La droga es un dato aparte: el nombre que la persona conoce es el que se muestra siempre. */}
        <input
          name="droga"
          value={droga}
          onChange={(e) => setDroga(e.target.value)}
          placeholder="Droga (opcional)"
          aria-label="Droga"
          autoComplete="off"
          maxLength={80}
          className="mt-3 w-full rounded-full border border-foreground/10 bg-card px-[18px] py-[13px] text-sm font-semibold outline-none placeholder:font-medium placeholder:text-faint focus-visible:ring-2 focus-visible:ring-primary/40"
        />
        <div className="mt-3 flex gap-[9px]">
          <input
            value={dosisTexto}
            onChange={(e) => setDosisTexto(e.target.value)}
            placeholder={config.placeholderDosis}
            aria-label="Dosis"
            autoComplete="off"
            className="min-w-0 flex-1 rounded-full border border-foreground/10 bg-card px-[18px] py-[13px] text-sm font-semibold outline-none placeholder:font-medium placeholder:text-faint focus-visible:ring-2 focus-visible:ring-primary/40"
          />
          <div className="w-[138px] shrink-0">
            <SelectForma
              valor={forma}
              onCambio={cambiarForma}
              className="w-full rounded-full border border-foreground/10 bg-card py-[13px] pl-[18px] text-sm font-bold outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            />
          </div>
        </div>
        <input type="hidden" name="dosis" value={dosisEnviada} />
        <input type="hidden" name="unidad" value={unidadEnviada} />
      </div>

      <div>
        <div className="border-b border-foreground/[0.07] pb-2.5">
          <div className="eyebrow text-subtle">Horarios</div>
        </div>
        <div className="mt-3.5">
          <EditorTomas tomas={tomas} onCambio={setTomas} forma={forma} />
        </div>
        {tomas.map((t, i) => (
          <span key={i} hidden>
            <input type="hidden" name="tomaHora" value={t.hora} />
            <input type="hidden" name="tomaComida" value={t.conComida} />
            <input type="hidden" name="tomaIndicacion" value={t.indicacion ?? ""} />
            <input type="hidden" name="tomaCantidad" value={t.cantidad ?? config.porDefecto} />
          </span>
        ))}
      </div>

      <FilaCuando cuando={cuando} onClick={() => setHojaCuando(true)} />
      {mostrarStock && (
        <FilaStock forma={forma} stock={stock} consumoPorDia={consumoPorDia} onClick={() => setHojaStock(true)} />
      )}
      <HojaCuando abierto={hojaCuando} valor={cuando} onCambio={setCuando} onCerrar={() => setHojaCuando(false)} />
      <HojaCuantoQueda
        abierto={hojaStock}
        forma={forma}
        valor={stock}
        onConfirmar={(n) => {
          setStock(n);
          setHojaStock(false);
        }}
        onCerrar={() => setHojaStock(false)}
      />

      {/* "No pudimos guardar" (V7): lo cargado sigue en el formulario. */}
      <ErrorGuardarSheet
        abierto={estado.status === "error" && ocultoPara !== estado}
        detalle={estado.status === "error" ? estado.message : null}
        reintentando={pendiente}
        onReintentar={() => formRef.current?.requestSubmit()}
        onCerrar={() => setOcultoPara(estado)}
        onDescartar={() => volver()}
      />

      <div
        className={cn(
          "flex gap-2.5",
          !enCharla && "fixed inset-x-0 bottom-0 z-20 mx-auto w-full max-w-md bg-gradient-to-t from-background from-70% to-transparent px-[18px] pt-4"
        )}
        style={enCharla ? undefined : { paddingBottom: "var(--safe-bottom)" }}
      >
        <button
          type="button"
          onClick={() => volver()}
          className="rounded-full border border-foreground/10 px-[22px] py-4 font-heading text-sm font-bold text-slate-brand"
        >
          {enCharla ? "Cancelar" : "Atrás"}
        </button>
        <button
          type="submit"
          disabled={!puedeGuardar || pendiente}
          className={cn(
            "flex-1 rounded-full py-4 font-heading text-sm font-extrabold tracking-[-0.01em] transition-all motion-reduce:transition-none",
            puedeGuardar && !pendiente
              ? "bg-primary text-primary-foreground shadow-[0_3px_10px_color-mix(in_srgb,var(--primary)_35%,transparent)]"
              : "bg-secondary text-subtle"
          )}
        >
          {pendiente ? "Guardando…" : etiquetaGuardar}
        </button>
      </div>
    </form>
  );
}

function Etiqueta({ text }: { text: string }) {
  return <div className="eyebrow border-b border-foreground/[0.07] pb-2.5 text-subtle">{text}</div>;
}
