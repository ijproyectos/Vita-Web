"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { VitaIcon } from "@/lib/vita-icons";
import type { Pendientes } from "@/lib/inicio/completar-perfiles";

// "vita te puede recordar…" (Inicio): lo que el onboarding ya no pregunta
// (turnos y mediciones) para el perfil ABIERTO, de a una cosa por vez:
// mediciones desde las 3 h y turnos desde las 6 h (no salen pegados). El botón abre el formulario, que carga para el perfil abierto
// (como el resto de la app). Cuándo se muestra lo decide el servidor
// (pendientesCompletar); "No, gracias" cierra ese tema en este celular.

const CLAVE = (personaId: string, tema: string) => `vita_recordar_${tema}_cerrada:${personaId}`;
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
  titulo: (nombre: string | null) => string;
  detalle: string;
  boton: string;
  href: string;
};

// En este orden: se muestra el primero que ya pueda aparecer (mediciones a las 3 h, turnos a las 6 h).
const TEMAS: Tema[] = [
  {
    clave: "mediciones",
    icono: "activity",
    titulo: (n) => (n ? `Las mediciones de ${n}` : "Tus mediciones en casa"),
    detalle: "Presión, azúcar o peso: elegí qué y a qué hora, y vita te recuerda cuándo medir.",
    boton: "Elegir cuándo",
    href: "/app/mi-salud/monitoreo/nuevo",
  },
  {
    clave: "turnos",
    icono: "calendar",
    titulo: (n) => (n ? `Los turnos médicos de ${n}` : "Tus turnos médicos"),
    detalle: "Cargá un turno y vita te lo recuerda el día antes, con la hora y el lugar.",
    boton: "Cargar un turno",
    href: "/app/agregar-turno",
  },
];

export function TarjetaCompletarPerfiles({
  personaId,
  nombre,
  pendientes,
}: {
  personaId: string;
  /** Primer nombre si el perfil abierto es otra persona; null si es el propio. */
  nombre: string | null;
  pendientes: Pendientes;
}) {
  // Temas cerrados en este celular, como texto ("turnos,mediciones"). En el
  // servidor no se sabe: no se pinta hasta leerlo (sin parpadeo).
  const cerrados = useSyncExternalStore(
    suscribir,
    () => {
      try {
        return TEMAS.filter((t) => localStorage.getItem(CLAVE(personaId, t.clave)) === "1")
          .map((t) => t.clave)
          .join(",");
      } catch {
        return "";
      }
    },
    () => null
  );
  if (cerrados === null) return null;
  const tema = TEMAS.find((t) => pendientes[t.clave] && !cerrados.split(",").includes(t.clave));
  if (!tema) return null;

  function cerrar(t: Tema) {
    try {
      localStorage.setItem(CLAVE(personaId, t.clave), "1");
    } catch {
      /* sin localStorage: vuelve a aparecer, no pasa nada */
    }
    window.dispatchEvent(new Event(EVENTO));
  }

  return (
    <div className="flex flex-col gap-3 rounded-[20px] bg-card p-4 shadow-card">
      <div className="flex items-center gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-[13px] bg-persona-1-tint text-teal-deep">
          <VitaIcon name={tema.icono} size={20} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="eyebrow text-subtle">vita te puede recordar</div>
          <div className="mt-[3px] font-heading text-[15px] font-extrabold tracking-[-0.02em]">{tema.titulo(nombre)}</div>
          <div className="mt-0.5 text-pretty text-[11.5px] font-medium leading-[1.4] text-subtle">{tema.detalle}</div>
        </div>
      </div>
      <Link
        href={tema.href}
        className="flex h-10 items-center justify-center rounded-full bg-primary text-[13.5px] font-extrabold text-primary-foreground shadow-cta-sm"
      >
        {tema.boton}
      </Link>
      <button type="button" onClick={() => cerrar(tema)} className="self-start px-1 text-[12.5px] font-bold text-subtle">
        No, gracias
      </button>
    </div>
  );
}
