"use client";

import { useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { VitaIcon } from "@/lib/vita-icons";
import { AvatarPersona } from "@/components/vita/avatar-persona";
import { cambiarPerfilActivoAction } from "@/app/app/familia/actions";
import type { ColorPerfil } from "@/lib/familia/tipos";
import type { Pendientes, PersonaCompletar } from "@/lib/inicio/completar-perfiles";

// "vita te puede recordar…" (Inicio): lo que el onboarding ya no pregunta
// (turnos y mediciones), de a UNA cosa por vez: primero los turnos y, cuando
// ya están cargados o se tocó "No, gracias", las mediciones. Un botón por
// persona; tocar "Elsa" la deja como perfil activo y abre el formulario.
// Cuándo se muestra y para quién lo decide el servidor (pendientesCompletar);
// "No, gracias" cierra ese tema en este celular.

const CLAVE = (usuarioId: string, tema: string) => `vita_recordar_${tema}_cerrada:${usuarioId}`;
const EVENTO = "vita-completar-perfiles";

function suscribir(aviso: () => void) {
  window.addEventListener("storage", aviso);
  window.addEventListener(EVENTO, aviso);
  return () => {
    window.removeEventListener("storage", aviso);
    window.removeEventListener(EVENTO, aviso);
  };
}

type Tema = {
  clave: keyof Pendientes;
  icono: "calendar" | "activity";
  titulo: (conFamilia: boolean) => string;
  detalle: string;
  boton: string;
  href: string;
};

// En este orden: se muestra el primero que siga pendiente.
const TEMAS: Tema[] = [
  {
    clave: "turnos",
    icono: "calendar",
    titulo: (f) => (f ? "Los turnos médicos" : "Tus turnos médicos"),
    detalle: "Cargá un turno y vita te lo recuerda el día antes, con la hora y el lugar.",
    boton: "Cargar un turno",
    href: "/app/agregar-turno",
  },
  {
    clave: "mediciones",
    icono: "activity",
    titulo: (f) => (f ? "Cuándo medir la presión o el azúcar" : "Cuándo medirte la presión o el azúcar"),
    detalle: "Elegí qué y a qué hora, y vita te recuerda cuándo medir.",
    boton: "Elegir cuándo",
    href: "/app/mi-salud/monitoreo/nuevo",
  },
];

export function TarjetaCompletarPerfiles({
  usuarioId,
  pendientes,
  colores,
  conFamilia,
}: {
  usuarioId: string;
  pendientes: Pendientes;
  colores: Record<string, ColorPerfil>;
  /** Hay alguien más en la familia: un botón por persona (si no, uno solo). */
  conFamilia: boolean;
}) {
  const router = useRouter();
  const [yendo, setYendo] = useState<string | null>(null);
  // Temas cerrados en este celular, como texto ("turnos,mediciones"). En el
  // servidor no se sabe: no se pinta hasta leerlo (sin parpadeo).
  const cerrados = useSyncExternalStore(
    suscribir,
    () => {
      try {
        return TEMAS.filter((t) => localStorage.getItem(CLAVE(usuarioId, t.clave)) === "1")
          .map((t) => t.clave)
          .join(",");
      } catch {
        return "";
      }
    },
    () => null
  );
  if (cerrados === null) return null;
  const tema = TEMAS.find((t) => pendientes[t.clave].length > 0 && !cerrados.split(",").includes(t.clave));
  if (!tema) return null;
  const personas = pendientes[tema.clave];

  function cerrar(t: Tema) {
    try {
      localStorage.setItem(CLAVE(usuarioId, t.clave), "1");
    } catch {
      /* sin localStorage: vuelve a aparecer, no pasa nada */
    }
    window.dispatchEvent(new Event(EVENTO));
  }

  async function ir(persona: PersonaCompletar, href: string) {
    setYendo(persona.id);
    const r = await cambiarPerfilActivoAction(persona.id).catch(() => ({ status: "error" as const, message: "" }));
    if (r.status === "error") {
      setYendo(null);
      toast.error("No pudimos abrir ese perfil. Probá de nuevo.");
      return;
    }
    router.push(href);
  }

  return (
    <div className="flex flex-col gap-3 rounded-[20px] bg-card p-4 shadow-card">
      <div className="flex items-center gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-[13px] bg-persona-1-tint text-teal-deep">
          <VitaIcon name={tema.icono} size={20} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="eyebrow text-subtle">vita te puede recordar</div>
          <div className="mt-[3px] font-heading text-[15px] font-extrabold tracking-[-0.02em]">{tema.titulo(conFamilia)}</div>
          <div className="mt-0.5 text-pretty text-[11.5px] font-medium leading-[1.4] text-subtle">{tema.detalle}</div>
        </div>
      </div>

      {conFamilia ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-0.5 text-[12px] font-bold text-subtle">¿De quién?</span>
          {personas.map((p) => (
            <button
              key={p.id}
              type="button"
              disabled={yendo !== null}
              onClick={() => void ir(p, tema.href)}
              className="flex h-9 items-center gap-1.5 rounded-full border border-teal-line bg-card pl-1 pr-3 text-[13px] font-bold text-teal-deep disabled:opacity-60"
            >
              <AvatarPersona nombre={p.nombre} color={colores[p.id] ?? "teal"} size={26} />
              {yendo === p.id ? "Abriendo…" : p.esPropio ? "Mío" : p.nombre.split(" ")[0]}
            </button>
          ))}
        </div>
      ) : (
        <button
          type="button"
          disabled={yendo !== null}
          onClick={() => void ir(personas[0], tema.href)}
          className="flex h-10 items-center justify-center rounded-full bg-primary text-[13.5px] font-extrabold text-primary-foreground shadow-cta-sm disabled:opacity-60"
        >
          {yendo ? "Abriendo…" : tema.boton}
        </button>
      )}

      <button type="button" onClick={() => cerrar(tema)} className="self-start px-1 text-[12.5px] font-bold text-subtle">
        No, gracias
      </button>
    </div>
  );
}
