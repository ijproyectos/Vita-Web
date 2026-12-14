"use client";

import { useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { VitaAvatar } from "@/components/vita/v-mark";
import { VitaIcon } from "@/lib/vita-icons";
import { cn } from "@/lib/utils";
import { CLASES_COLOR } from "@/lib/familia/colores";
import type { ColorPerfil } from "@/lib/familia/tipos";
import { MINUTOS_VIGENCIA_CODIGO_ACCESO } from "@/lib/acceso-codigo/tipos";
import { mensajeCodigoAcceso } from "@/lib/acceso-codigo/enlace";
import { useGrabacionVoz } from "@/lib/voz/usar-grabacion-voz";

// Piezas de UI compartidas por el onboarding conversacional nuevo
// (/onboarding/conversar) — bocadillos de chat, chips, indicador de
// "escribiendo" y el campo de entrada texto+voz. La fuente de verdad visual
// es el diseño V7 (`pantallas/V7/design v0 vita/Onboarding.dc.html`).

export type Mensaje = {
  id: string;
  from: "vita" | "user";
  texto: string;
  // Duración aproximada en segundos, solo si el mensaje vino por dictado —
  // ver CampoEntrada. Se calcula client-side (Date.now() al iniciar menos
  // Date.now() al recibir la transcripción), no viene de ningún metadato
  // real del archivo de audio (que ya se descarta apenas se transcribe).
  audioSeg?: number;
  // Tarjeta congelada: un widget (consentimiento, remedio, código, resumen) que
  // quedó en el historial como solo lectura, mostrando lo que se eligió. Si está,
  // se dibuja la tarjeta en vez de la burbuja (`texto` va vacío).
  tarjeta?: ReactNode;
};

const ANIM_ENTRADA = "animate-in fade-in slide-in-from-bottom-1.5 duration-300";

// Avatar de vita junto a la burbuja (V7: 38px sobre círculo claro). Solo se
// dibuja en la última burbuja consecutiva de vita; en las demás queda el hueco.
function AvatarBurbuja({ visible }: { visible: boolean }) {
  if (!visible) return <div className="size-[38px] shrink-0" aria-hidden="true" />;
  return (
    <div className="flex size-[38px] shrink-0 items-center justify-center overflow-hidden rounded-full bg-avatar-fondo ring-1 ring-ink/5">
      <VitaAvatar size={34} />
    </div>
  );
}

export function Burbuja({ m, conAvatar = true }: { m: Mensaje; conAvatar?: boolean }) {
  if (m.from === "user") {
    return (
      <div className={cn("flex justify-end", ANIM_ENTRADA)}>
        <div className="max-w-[78%] whitespace-pre-line rounded-[20px_20px_6px_20px] bg-primary px-[15px] py-[11px] text-[14.5px] font-medium leading-[1.45] text-primary-foreground shadow-bubble">
          {typeof m.audioSeg === "number" && (
            <div className="mb-1 text-[11px] font-bold uppercase tracking-wide text-primary-foreground/75">
              Audio · 0:{String(Math.min(59, m.audioSeg)).padStart(2, "0")}
            </div>
          )}
          {m.texto}
        </div>
      </div>
    );
  }

  return (
    <div className={cn("flex items-end gap-2", ANIM_ENTRADA)}>
      <AvatarBurbuja visible={conAvatar} />
      <div className="max-w-[78%] whitespace-pre-line rounded-[20px_20px_20px_6px] bg-card px-4 py-3 text-[14.5px] font-medium leading-[1.5] shadow-card">
        {m.texto}
      </div>
    </div>
  );
}

export function PuntosEscribiendo() {
  return (
    <div className="flex items-end gap-2">
      <AvatarBurbuja visible />
      <div className="flex gap-[5px] rounded-[20px_20px_20px_6px] bg-card px-[17px] py-3.5 shadow-card">
        {[0, 1, 2].map((i) => (
          <span key={i} className="size-1.5 animate-pulse rounded-full bg-primary" style={{ animationDelay: `${i * 0.15}s` }} />
        ))}
      </div>
    </div>
  );
}

export function ChipBoton({ texto, onClick, disabled }: { texto: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="rounded-full border border-teal-line bg-card px-[15px] py-2.5 text-[13.5px] font-bold text-teal-deep transition-colors disabled:opacity-50"
    >
      {texto}
    </button>
  );
}

/**
 * Chips de selección múltiple (condiciones, alergias): las opciones normales
 * se tildan, las "solas" (Ninguna / Saltear) responden de una, y "Listo"
 * aparece cuando hay algo tildado. Mismo comportamiento que `MULTI` del diseño.
 */
type EstadoTab = "activo" | "inactivo" | "completo";

// "Vos" siempre es teal (el color de marca); la persona cuidada usa el color
// que se le asignó al crear su perfil (perfiles.color, tokens --persona-*).
type ColorTab = ColorPerfil;

export function EncabezadoConversar({
  tabs,
  escribiendo,
  hayAvance,
  terminando = false,
  onTerminar,
}: {
  tabs: { label: string; estado: EstadoTab; color: ColorTab }[];
  escribiendo: boolean;
  /** Ya hay algo guardado: el botón dice "Terminar después" en vez de "Saltar". */
  hayAvance: boolean;
  /** Ya se tocó: cerrar la charla y abrir la app tarda, así que se avisa y no se repite. */
  terminando?: boolean;
  onTerminar: () => void;
}) {
  return (
    <header className="shrink-0 bg-card px-[18px] pb-3.5 pt-14 shadow-header">
      <div className="flex items-center gap-3">
        <div className="flex size-[52px] shrink-0 items-center justify-center overflow-hidden rounded-full bg-avatar-fondo ring-1 ring-ink/5">
          <VitaAvatar size={46} estado={escribiendo ? "thinking" : "idle"} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="font-heading text-[21px] font-extrabold leading-none tracking-[-0.05em]">
            vi<span className="text-primary">ta</span>
          </div>
          <div className="mt-[5px] text-xs font-semibold text-subtle">{escribiendo ? "Escribiendo…" : "Armando tu perfil"}</div>
        </div>
        <button
          type="button"
          onClick={onTerminar}
          disabled={terminando}
          aria-busy={terminando}
          className="shrink-0 rounded-full bg-canvas px-3.5 py-[9px] text-[13px] font-bold text-slate-brand disabled:opacity-60"
        >
          {terminando ? "Cargando tu perfil…" : hayAvance ? "Terminar después" : "Saltar"}
        </button>
      </div>

      {tabs.length > 1 && (
        <div className="mt-3 flex gap-2">
          {tabs.map((t) => (
            <span
              key={t.label}
              className={cn(
                "flex-1 rounded-full px-3 py-2 text-center text-[12.5px] font-bold transition-colors",
                t.estado === "activo" && cn(CLASES_COLOR[t.color].solido, "text-primary-foreground"),
                t.estado === "completo" && cn(CLASES_COLOR[t.color].fondo, CLASES_COLOR[t.color].tinta),
                t.estado === "inactivo" && "bg-canvas text-subtle"
              )}
            >
              {t.label}
            </span>
          ))}
        </div>
      )}

    </header>
  );
}

/**
 * Campo de entrada texto + dictado por voz, compartido por todos los pasos
 * de texto libre del flujo (nombre/edad, medicamentos). Reutiliza
 * useGrabacionVoz (lib/voz/usar-grabacion-voz.ts) tal cual — no se
 * reimplementa una segunda captura de audio. A diferencia del modo
 * manos-libres del chat con vita, acá es como WhatsApp: mantener presionado
 * el micrófono graba y soltarlo lo manda (un toque corto avisa "Mantené
 * presionado para hablar"). La transcripción se envía sola (no pasa por el input de texto),
 * mismo criterio visual que el mock ("AUDIO · 0:06" en la burbuja).
 */
export function CampoEntrada({
  onEnviar,
  disabled,
  activo = true,
  placeholder = "Escribí o mantené el micrófono",
}: {
  onEnviar: (texto: string, audioSeg?: number) => void;
  disabled?: boolean;
  // false = barra inerte "Elegí una opción" (V7: el paso actual se responde con chips).
  activo?: boolean;
  placeholder?: string;
}) {
  const [texto, setTexto] = useState("");
  const inicioGrabacionRef = useRef(0);
  // El dedo sigue sobre el micrófono (se soltó antes de que arrancara = no grabar).
  const apretadoRef = useRef(false);
  // "Mantené presionado para hablar": se muestra un momento tras un toque corto.
  const [ayuda, setAyuda] = useState(false);
  const ayudaTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Como WhatsApp: mantener presionado el micrófono graba; al soltar se manda.
  const { estado, iniciar, detener, terminar } = useGrabacionVoz({
    manual: true,
    onTranscripcion: (transcripto) => {
      // new Date() en vez de Date.now(): ver CLAUDE.md (lint de pureza).
      const duracionSeg = Math.max(1, Math.round((new Date().getTime() - inicioGrabacionRef.current) / 1000));
      detener();
      onEnviar(transcripto, duracionSeg);
    },
    onError: (mensaje) => {
      toast.error(mensaje);
      detener();
    },
  });

  function mostrarAyuda() {
    setAyuda(true);
    if (ayudaTimer.current) clearTimeout(ayudaTimer.current);
    ayudaTimer.current = setTimeout(() => setAyuda(false), 2200);
  }

  async function apretar() {
    if (estado !== "inactivo") return;
    apretadoRef.current = true;
    setAyuda(false);
    inicioGrabacionRef.current = new Date().getTime();
    const resultado = await iniciar();
    if (!resultado.ok) {
      apretadoRef.current = false;
      toast.error(
        resultado.motivo === "permiso-denegado"
          ? "Necesitamos acceso al micrófono para dictar."
          : "Tu navegador no soporta dictado por voz."
      );
      return;
    }
    // Lo soltó mientras se abría el micrófono (o mientras pedía permiso).
    if (!apretadoRef.current) {
      detener();
      mostrarAyuda();
    }
  }

  function soltar() {
    if (!apretadoRef.current) return;
    apretadoRef.current = false;
    // Toque corto: no es un dictado, es que no sabía que hay que mantener.
    if (new Date().getTime() - inicioGrabacionRef.current < 500) {
      detener();
      mostrarAyuda();
      return;
    }
    terminar();
  }

  function enviarTexto() {
    const limpio = texto.trim();
    if (!limpio) return;
    setTexto("");
    onEnviar(limpio);
  }

  const grabando = estado === "grabando" || estado === "escuchando";
  const procesando = estado === "procesando";
  const habilitado = activo && !disabled;
  const puedeEnviar = habilitado && texto.trim() !== "";

  return (
    <div className="relative">
      {ayuda && (
        <div role="status" className="absolute -top-11 right-0 rounded-full bg-ink px-3.5 py-2 text-[12.5px] font-bold text-background shadow-card">
          Mantené presionado para hablar
        </div>
      )}
      <div
        className={cn(
          "flex items-center gap-2 rounded-full py-[5px] pl-[18px] pr-[5px] transition-shadow",
          grabando || procesando ? "bg-chip-teal-bg" : "bg-canvas",
          habilitado && "shadow-[0_0_0_2px_var(--primary)]"
        )}
      >
        {grabando || procesando ? (
          <div role="status" aria-live="polite" className="flex min-w-0 flex-1 items-center gap-2.5 py-2.5">
            {procesando ? (
              <span aria-hidden className="size-4 shrink-0 animate-spin rounded-full border-2 border-primary/25 border-t-primary motion-reduce:animate-none" />
            ) : (
              <span aria-hidden className="size-2.5 shrink-0 animate-pulse rounded-full bg-primary motion-reduce:animate-none" />
            )}
            <span className="truncate text-[14.5px] font-extrabold text-teal-deep">
              {procesando ? "Escribiendo lo que dijiste…" : "Te escucho… soltá para enviar"}
            </span>
          </div>
        ) : (
          <input
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && enviarTexto()}
            disabled={!habilitado}
            aria-label={activo ? placeholder : "Elegí una opción"}
            placeholder={!activo ? "Elegí una opción" : placeholder}
            className="min-w-0 flex-1 bg-transparent py-2.5 text-[15px] font-medium outline-none placeholder:text-subtle disabled:opacity-100"
          />
        )}
        {habilitado && !texto.trim() && !procesando && (
          <button
            type="button"
            aria-label="Mantené presionado para hablar"
            onPointerDown={(e) => {
              e.preventDefault();
              void apretar();
            }}
            onPointerUp={soltar}
            onPointerCancel={soltar}
            onPointerLeave={soltar}
            onContextMenu={(e) => e.preventDefault()}
            style={{ touchAction: "none", WebkitUserSelect: "none", WebkitTouchCallout: "none" }}
            className={cn(
              "flex size-11 shrink-0 select-none items-center justify-center rounded-full transition-transform",
              grabando ? "scale-110 bg-primary text-primary-foreground" : "bg-chip-teal-bg text-primary"
            )}
          >
            <VitaIcon name="mic" size={18} />
          </button>
        )}
        {!grabando && !procesando && (
          <button
            type="button"
            onClick={enviarTexto}
            disabled={!puedeEnviar}
            aria-label="Enviar"
            className={cn(
              "flex size-11 shrink-0 items-center justify-center rounded-full text-primary-foreground transition-colors",
              puedeEnviar ? "bg-primary" : "bg-deshabilitado"
            )}
          >
            <VitaIcon name="send" size={18} />
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * Tarjeta del código de acceso en la charla (f_share): los seis dígitos, copiar
 * y compartir (hoja nativa del celular; si no hay, WhatsApp web). El código es
 * real (un solo uso) y se muestra solo acá: en la DB queda el hash.
 */
export function TarjetaCodigoCompartir({ nombre, codigo, venceA }: { nombre: string; codigo: string; venceA: string }) {
  const [copiado, setCopiado] = useState(false);

  function mensaje() {
    return mensajeCodigoAcceso({ codigo, origen: window.location.origin });
  }

  async function copiar() {
    try {
      await navigator.clipboard.writeText(codigo);
      setCopiado(true);
      toast.success("Código copiado");
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      toast.error("No pudimos copiar el código.");
    }
  }

  async function compartir() {
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ text: mensaje() });
      } catch {
        /* la persona cerró la hoja de compartir: no es un error */
      }
      return;
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(mensaje())}`, "_blank", "noopener,noreferrer");
  }

  return (
    <div className="flex flex-col items-center rounded-[20px] bg-card px-4 pb-4 pt-[18px] text-center shadow-card">
      <div className="eyebrow text-subtle">Código para {nombre}</div>
      <div className="mt-3.5 grid w-full grid-cols-6 gap-1.5" role="img" aria-label={`Código ${codigo.split("").join(" ")}`}>
        {codigo.split("").map((c, i) => (
          <div key={i} aria-hidden className="flex h-[52px] items-center justify-center rounded-[14px] bg-secondary font-heading text-[26px] font-extrabold text-teal-deep">
            {c}
          </div>
        ))}
      </div>
      <div className="mt-4 flex w-full gap-2">
        <button type="button" onClick={compartir} className="flex-1 rounded-full bg-primary py-[12px] font-heading text-[13.5px] font-extrabold text-primary-foreground shadow-cta">
          Compartir
        </button>
        <button
          type="button"
          onClick={copiar}
          className="rounded-full bg-card px-5 py-[12px] font-heading text-[13.5px] font-extrabold text-teal-deep shadow-[inset_0_0_0_1.5px_var(--chip-teal-bg)]"
        >
          {copiado ? "Copiado" : "Copiar"}
        </button>
      </div>
      <p className="mt-3 text-pretty text-[11.5px] font-medium text-subtle">
        Vence a las {venceA} ({MINUTOS_VIGENCIA_CODIGO_ACCESO} minutos desde que se generó) y sirve una sola vez. Si se vence, le mandás otro desde Familia.
      </p>
    </div>
  );
}
