"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { VitaIcon } from "@/lib/vita-icons";

// "¿Tenés algún turno médico?" en Inicio. El onboarding ya no pregunta los
// turnos: Inicio los ofrece desde 3 h después (cuándo se muestra lo decide el
// servidor con mostrarSugerenciaTurno). "No, gracias" la cierra para siempre en
// este celular y para esta persona (localStorage).

const clave = (personaId: string) => `vita_sugerir_turno_cerrada:${personaId}`;
const EVENTO = "vita-sugerir-turno";

function suscribir(aviso: () => void) {
  window.addEventListener("storage", aviso);
  window.addEventListener(EVENTO, aviso);
  return () => {
    window.removeEventListener("storage", aviso);
    window.removeEventListener(EVENTO, aviso);
  };
}

export function TarjetaSumarTurno({ personaId, nombre }: { personaId: string; nombre: string | null }) {
  // En el servidor no se sabe si se cerró: no se pinta hasta leerlo (sin parpadeo).
  const cerrada = useSyncExternalStore(
    suscribir,
    () => {
      try {
        return localStorage.getItem(clave(personaId)) === "1";
      } catch {
        return false;
      }
    },
    () => true
  );
  if (cerrada) return null;

  function cerrar() {
    try {
      localStorage.setItem(clave(personaId), "1");
    } catch {
      /* sin localStorage: vuelve a aparecer, no pasa nada */
    }
    window.dispatchEvent(new Event(EVENTO));
  }

  return (
    <div className="flex flex-col gap-3 rounded-[20px] bg-card p-4 shadow-card">
      <div className="flex items-center gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-[13px] bg-persona-1-tint text-teal-deep">
          <VitaIcon name="calendar" size={20} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="eyebrow text-subtle">Completá {nombre ? `el perfil de ${nombre}` : "tu perfil"}</div>
          <div className="mt-[3px] font-heading text-[15px] font-extrabold tracking-[-0.02em]">
            {nombre ? `¿${nombre} tiene algún turno médico?` : "¿Tenés algún turno médico?"}
          </div>
          <div className="mt-0.5 text-pretty text-[11.5px] font-medium leading-[1.4] text-subtle">
            Cargalo y vita te avisa el día antes, con la hora y el lugar.
          </div>
        </div>
      </div>
      <div className="flex gap-2">
        <button type="button" onClick={cerrar} className="h-10 rounded-full px-4 text-[13px] font-bold text-slate-brand">
          No, gracias
        </button>
        <Link
          href="/app/agregar-turno"
          className="flex h-10 flex-1 items-center justify-center rounded-full bg-primary text-[13.5px] font-extrabold text-primary-foreground shadow-cta-sm"
        >
          Cargar un turno
        </Link>
      </div>
    </div>
  );
}
