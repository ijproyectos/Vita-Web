"use client";

import { useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { VitaIcon } from "@/lib/vita-icons";
import { cn } from "@/lib/utils";
import { AvatarPersona } from "@/components/vita/avatar-persona";
import { cambiarPerfilActivoAction } from "@/app/app/familia/actions";
import type { ColorPerfil } from "@/lib/familia/tipos";
import type { Pendientes, PersonaCompletar } from "@/lib/inicio/completar-perfiles";

// "Completá los perfiles" (Inicio): UNA sola tarjeta para todo lo que el
// onboarding ya no pregunta (turnos y mediciones), con un botón por persona.
// Tocar "Elsa" la deja como perfil activo y abre el formulario: no hace falta
// cambiar de perfil a mano. Cuándo se muestra y para quién lo decide el
// servidor (pendientesCompletar); "No, gracias" la cierra en este celular.

const CLAVE = (usuarioId: string) => `vita_completar_perfiles_cerrada:${usuarioId}`;
const EVENTO = "vita-completar-perfiles";

function suscribir(aviso: () => void) {
  window.addEventListener("storage", aviso);
  window.addEventListener(EVENTO, aviso);
  return () => {
    window.removeEventListener("storage", aviso);
    window.removeEventListener(EVENTO, aviso);
  };
}

type Fila = {
  clave: keyof Pendientes;
  icono: "calendar" | "activity";
  titulo: string;
  detalle: string;
  href: string;
};

const FILAS: Fila[] = [
  { clave: "turnos", icono: "calendar", titulo: "Turnos médicos", detalle: "vita te avisa el día antes.", href: "/app/agregar-turno" },
  {
    clave: "mediciones",
    icono: "activity",
    titulo: "Mediciones en casa",
    detalle: "Presión, azúcar o peso: vita te recuerda cuándo medir.",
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
  /** Hay alguien más en la familia: los botones llevan nombre (si no, "Cargar"). */
  conFamilia: boolean;
}) {
  const router = useRouter();
  const [yendo, setYendo] = useState<string | null>(null);
  // En el servidor no se sabe si se cerró: no se pinta hasta leerlo (sin parpadeo).
  const cerrada = useSyncExternalStore(
    suscribir,
    () => {
      try {
        return localStorage.getItem(CLAVE(usuarioId)) === "1";
      } catch {
        return false;
      }
    },
    () => true
  );
  const filas = FILAS.filter((f) => pendientes[f.clave].length > 0);
  if (cerrada || filas.length === 0) return null;

  function cerrar() {
    try {
      localStorage.setItem(CLAVE(usuarioId), "1");
    } catch {
      /* sin localStorage: vuelve a aparecer, no pasa nada */
    }
    window.dispatchEvent(new Event(EVENTO));
  }

  async function ir(persona: PersonaCompletar, href: string) {
    const clave = `${persona.id}:${href}`;
    setYendo(clave);
    const r = await cambiarPerfilActivoAction(persona.id).catch(() => ({ status: "error" as const, message: "" }));
    if (r.status === "error") {
      setYendo(null);
      toast.error("No pudimos abrir ese perfil. Probá de nuevo.");
      return;
    }
    router.push(href);
  }

  return (
    <div className="flex flex-col gap-3.5 rounded-[20px] bg-card p-4 shadow-card">
      <div>
        <div className="eyebrow text-subtle">{conFamilia ? "Completá los perfiles" : "Completá tu perfil"}</div>
        <div className="mt-[3px] font-heading text-[15px] font-extrabold tracking-[-0.02em]">
          {filas.length > 1 ? "Dos cosas más que vita puede cuidar" : "Algo más que vita puede cuidar"}
        </div>
      </div>

      {filas.map((f) => (
        <div key={f.clave} className="flex flex-col gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex size-8 shrink-0 items-center justify-center rounded-[10px] bg-persona-1-tint text-teal-deep">
              <VitaIcon name={f.icono} size={16} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[13.5px] font-extrabold">{f.titulo}</div>
              <div className="text-[11.5px] font-medium leading-[1.35] text-subtle">{f.detalle}</div>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5 pl-[42px]">
            {pendientes[f.clave].map((p) => {
              const clave = `${p.id}:${f.href}`;
              return (
                <button
                  key={p.id}
                  type="button"
                  disabled={yendo !== null}
                  onClick={() => void ir(p, f.href)}
                  className={cn(
                    "flex h-9 items-center gap-1.5 rounded-full border border-teal-line bg-card pr-3 text-[13px] font-bold text-teal-deep disabled:opacity-60",
                    conFamilia ? "pl-1" : "pl-3"
                  )}
                >
                  {conFamilia && <AvatarPersona nombre={p.nombre} color={colores[p.id] ?? "teal"} size={26} />}
                  {yendo === clave ? "Abriendo…" : conFamilia ? (p.esPropio ? "Vos" : p.nombre.split(" ")[0]) : "Cargar"}
                  <VitaIcon name="plus" size={12} strokeWidth={2.8} />
                </button>
              );
            })}
          </div>
        </div>
      ))}

      <button type="button" onClick={cerrar} className="self-start px-1 text-[12.5px] font-bold text-subtle">
        No, gracias
      </button>
    </div>
  );
}
