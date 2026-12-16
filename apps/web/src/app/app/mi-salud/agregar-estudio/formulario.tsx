"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { VitaIcon } from "@/lib/vita-icons";
import { TIPO_PDF, type DatosExtraidos } from "@/lib/estudios/tipos";
import { MAX_BYTES_ESTUDIO } from "@/lib/subidas/logica";
import { prepararParaSubir } from "@/lib/subidas/preparar";
import { MedicosEstudio, ResultadosEstudio } from "@/components/vita/estudio-resultados";
import { analizarEstudioAction, descartarArchivoEstudioAction, guardarEstudioAction } from "../estudio-actions";
import type { EstudioParecido } from "@/lib/estudios/nucleo";

const CLASE_CAMPO =
  "w-full rounded-full border border-foreground/10 bg-card px-[18px] py-[13px] text-sm font-semibold outline-none placeholder:font-medium placeholder:text-faint focus-visible:ring-2 focus-visible:ring-primary/40";

// Lo que ya se subió y se leyó, esperando que el usuario lo revise.
type Subido = { path: string; tipo: string; datos: DatosExtraidos | null; huella: string; parecido: EstudioParecido | null };

function fechaCorta(f: string | null): string {
  const m = f?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
}

/** "Análisis de sangre del 12/03/2026", o lo que haya. */
function describir(e: EstudioParecido): string {
  const fecha = fechaCorta(e.fecha) || `cargado el ${fechaCorta(e.creado)}`;
  return `${e.nombre ?? "Un estudio"} · ${fecha}`;
}

// Dos entradas distintas a propósito: `capture="environment"` abre la cámara
// trasera directo en mobile; el otro input deja elegir una foto de la galería
// o un PDF. Ninguno tiene `name`: el archivo elegido vive en estado y se
// agrega al FormData en la acción (así un solo input "gana", no dos).
export function FormularioAgregarEstudio({ lugarDisponible }: { lugarDisponible: boolean }) {
  const router = useRouter();
  const camaraRef = useRef<HTMLInputElement>(null);
  const archivoRef = useRef<HTMLInputElement>(null);
  const [errorLocal, setErrorLocal] = useState<string | null>(null);
  const [archivo, setArchivo] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const [preparando, setPreparando] = useState(false);

  async function elegirArchivo(e: React.ChangeEvent<HTMLInputElement>) {
    const elegido = e.target.files?.[0] ?? null;
    e.target.value = ""; // permite volver a elegir el mismo archivo
    if (!elegido) return;
    setErrorLocal(null);
    setPreparando(true);
    const r = await prepararParaSubir(elegido, MAX_BYTES_ESTUDIO);
    setPreparando(false);
    if (!r.ok) {
      setErrorLocal(r.mensaje);
      return;
    }
    const f = r.archivo;
    setArchivo(f);
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return f.type !== TIPO_PDF ? URL.createObjectURL(f) : null;
    });
  }

  const [subido, setSubido] = useState<Subido | null>(null);
  // El mismo archivo ya estaba cargado: se pregunta antes de subirlo otra vez.
  const [duplicado, setDuplicado] = useState<EstudioParecido | null>(null);
  const [nombre, setNombre] = useState("");
  const [fecha, setFecha] = useState("");
  const [lugar, setLugar] = useState("");
  const [analizando, startAnalisis] = useTransition();
  const [guardando, startGuardado] = useTransition();
  const pendiente = analizando || guardando;

  // Paso 1: sube y lee el archivo; el estudio todavía no existe.
  function analizar(igual = false) {
    if (!archivo) return;
    setErrorLocal(null);
    setDuplicado(null);
    const formData = new FormData();
    formData.set("archivo", archivo);
    if (igual) formData.set("igual", "1");
    startAnalisis(async () => {
      try {
        const r = await analizarEstudioAction(formData);
        if (r.status === "error") {
          setErrorLocal(r.message);
          return;
        }
        if (r.status === "duplicado") {
          setDuplicado(r.estudio);
          return;
        }
        // Revisión antes de guardar (decisión 2026-12-13): se ve lo que leyó vita
        // y se puede corregir nombre, fecha y lugar.
        setSubido({ path: r.path, tipo: r.tipo, datos: r.datos, huella: r.huella, parecido: r.parecido });
        setNombre(r.datos?.tipo ?? "");
        setFecha(r.datos?.fecha ?? "");
        setLugar(r.datos?.lugar ?? "");
      } catch {
        setErrorLocal("No pudimos subir el archivo. Probá de nuevo.");
      }
    });
  }

  // Paso 2: guarda con lo que el usuario confirmó.
  function guardar() {
    if (!subido) return;
    setErrorLocal(null);
    startGuardado(async () => {
      try {
        const r = await guardarEstudioAction({ path: subido.path, tipo: subido.tipo, nombre, fecha, lugar, extraccion: subido.datos, huella: subido.huella });
        if (r.status === "error") {
          setErrorLocal(r.message);
          return;
        }
        toast.success("Estudio agregado");
        router.replace("/app/mi-salud");
      } catch {
        setErrorLocal("No pudimos guardar el estudio. Probá de nuevo.");
      }
    });
  }

  function cambiarArchivo() {
    if (subido) void descartarArchivoEstudioAction(subido.path);
    setSubido(null);
    setDuplicado(null);
    setArchivo(null);
    setErrorLocal(null);
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  }

  const esPdf = archivo?.type === TIPO_PDF;

  return (
    <div className="flex flex-col gap-5">
      {!archivo ? (
        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={() => camaraRef.current?.click()}
            disabled={pendiente || preparando}
            className="flex items-center gap-3.5 rounded-[20px] bg-card p-4 text-left shadow-card transition-transform active:scale-[0.99] motion-reduce:transition-none"
          >
            <div className="flex size-[46px] shrink-0 items-center justify-center rounded-[15px] bg-chip-teal-bg text-chip-teal-ink">
              <VitaIcon name="camera" size={22} />
            </div>
            <div className="flex-1">
              <div className="font-heading text-[15px] font-extrabold tracking-[-0.25px]">Sacar foto</div>
              <div className="mt-0.5 text-xs font-medium text-subtle">Del papel que te dio el laboratorio</div>
            </div>
          </button>
          <button
            type="button"
            onClick={() => archivoRef.current?.click()}
            disabled={pendiente || preparando}
            className="flex items-center gap-3.5 rounded-[20px] bg-card p-4 text-left shadow-card transition-transform active:scale-[0.99] motion-reduce:transition-none"
          >
            <div className="flex size-[46px] shrink-0 items-center justify-center rounded-[15px] bg-chip-amber-bg text-chip-amber-ink">
              <VitaIcon name="doc" size={22} />
            </div>
            <div className="flex-1">
              <div className="font-heading text-[15px] font-extrabold tracking-[-0.25px]">Subir PDF</div>
              <div className="mt-0.5 text-xs font-medium text-subtle">Un archivo guardado en el celular</div>
            </div>
          </button>
          {preparando && <p className="text-center text-[12.5px] font-medium text-slate-brand">Preparando la foto…</p>}
        </div>
      ) : (
        <div className="flex flex-col gap-[18px]">
          <div className="flex items-center gap-3 rounded-[18px] bg-card px-3.5 py-3 shadow-item">
            {previewUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- preview local de un blob: URL, no un asset de Next
              <img src={previewUrl} alt="" className="h-12 w-10 shrink-0 rounded-lg border border-foreground/[0.07] object-cover" />
            ) : (
              <div className="flex h-12 w-10 shrink-0 items-end justify-center rounded-lg border border-foreground/[0.07] bg-canvas pb-1.5 text-[9px] font-extrabold tracking-[0.08em] text-slate-brand">
                {esPdf ? "PDF" : "FOTO"}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-extrabold">{archivo.name}</div>
              <div className="mt-px text-[11.5px] font-medium text-subtle">{subido ? "Listo para guardar" : "Listo para analizar"}</div>
            </div>
            <button
              type="button"
              onClick={cambiarArchivo}
              disabled={pendiente}
              className="px-2 py-1.5 text-[12.5px] font-bold text-teal-deep"
            >
              Cambiar
            </button>
          </div>
          {duplicado && !subido && (
            <div className="rounded-[20px] bg-chip-amber-bg p-4">
              <div className="font-heading text-[15px] font-extrabold tracking-[-0.25px] text-chip-amber-ink">Ya subiste este archivo</div>
              <div className="mt-1 text-[13px] font-semibold text-slate-brand">{describir(duplicado)}</div>
              <div className="mt-3 flex flex-wrap gap-2">
                <Link
                  href={`/app/mi-salud/estudios/${duplicado.id}`}
                  className="rounded-full bg-card px-4 py-2 text-[13px] font-bold text-teal-deep shadow-item"
                >
                  Ver estudio
                </Link>
                <button
                  type="button"
                  onClick={() => analizar(true)}
                  disabled={pendiente}
                  className="rounded-full px-4 py-2 text-[13px] font-bold text-slate-brand"
                >
                  Subirlo igual
                </button>
              </div>
            </div>
          )}
          {subido ? (
            <>
              {subido.parecido && (
                <div className="rounded-[16px] bg-chip-amber-bg px-3.5 py-3 text-[12.5px] font-semibold leading-[1.45] text-chip-amber-ink">
                  Parece que ya tenés este estudio: {describir(subido.parecido)}.{" "}
                  <Link href={`/app/mi-salud/estudios/${subido.parecido.id}`} className="font-bold underline">
                    Ver estudio
                  </Link>
                </div>
              )}
              <p className="-mb-1.5 px-0.5 text-[12.5px] font-medium leading-[1.45] text-slate-brand">
                {subido.datos ? "Listo, lo leí. Revisá que esté bien y guardalo." : "No pude leer el archivo. Completá el nombre y la fecha a mano."}
              </p>
              <label className="flex flex-col gap-1.5">
                <span className="pl-1 text-[12.5px] font-semibold text-slate-brand">Nombre</span>
                <input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="ej. Análisis de sangre" className={CLASE_CAMPO} />
              </label>
              <div className={lugarDisponible ? "grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-2.5" : ""}>
                <label className="flex min-w-0 flex-col gap-1.5">
                  <span className="pl-1 text-[12.5px] font-semibold text-slate-brand">Fecha</span>
                  <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className={CLASE_CAMPO} />
                </label>
                {lugarDisponible && (
                  <label className="flex min-w-0 flex-col gap-1.5">
                    <span className="pl-1 text-[12.5px] font-semibold text-slate-brand">Lugar</span>
                    <input value={lugar} onChange={(e) => setLugar(e.target.value)} placeholder="ej. Lab Hidalgo" className={CLASE_CAMPO} />
                  </label>
                )}
              </div>
              {subido.datos && subido.datos.medicos.length > 0 && (
                <div className="px-1">
                  <div className="text-[12.5px] font-semibold text-slate-brand">{subido.datos.medicos.length === 1 ? "Médico" : "Médicos"}</div>
                  <MedicosEstudio medicos={subido.datos.medicos} className="mt-1" />
                </div>
              )}
              {subido.datos && (
                <div className="rounded-[20px] bg-card p-4 shadow-card">
                  <div className="eyebrow text-subtle">Lo que leí</div>
                  {subido.datos.resumen && (
                    <p className="mt-1.5 text-[14.5px] font-bold leading-[1.4] tracking-[-0.2px] text-pretty">{subido.datos.resumen}</p>
                  )}
                  <ResultadosEstudio valores={subido.datos.valores} />
                  <p className="mt-3 text-[11.5px] font-medium leading-[1.4] text-subtle">Resumen de vita. No reemplaza la lectura del médico.</p>
                </div>
              )}
            </>
          ) : (
            <p className="px-0.5 text-[12.5px] font-medium leading-[1.45] text-slate-brand">
              vita lee el archivo y completa nombre, fecha, resultados y médicos. Antes de guardar lo revisás vos.
            </p>
          )}
        </div>
      )}
      <input
        ref={camaraRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={elegirArchivo}
        className="hidden"
      />
      <input
        ref={archivoRef}
        type="file"
        accept="image/*,application/pdf"
        onChange={elegirArchivo}
        className="hidden"
      />

      {errorLocal && (
        <p className="rounded-[14px] bg-destructive/10 px-3.5 py-2.5 text-center text-sm text-destructive">{errorLocal}</p>
      )}

      {archivo && !(duplicado && !subido) && (
        <button
          type="button"
          onClick={subido ? guardar : () => analizar()}
          disabled={pendiente}
          className="rounded-full bg-primary p-4 font-heading text-[14.5px] font-extrabold tracking-[-0.2px] text-primary-foreground shadow-cta transition-transform active:scale-[0.98] disabled:opacity-60 motion-reduce:transition-none"
        >
          {analizando ? "Analizando…" : guardando ? "Guardando…" : subido ? (subido.parecido ? "Guardar igual" : "Guardar estudio") : "Analizar estudio"}
        </button>
      )}
    </div>
  );
}
