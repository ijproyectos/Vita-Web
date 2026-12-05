"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { VitaIcon } from "@/lib/vita-icons";
import { marcarTodosTomadosAction } from "./actions";

// Regresión real encontrada por el review: el botón de marcar todo de una
// se había perdido al migrar de Medicamentos (dialog viejo) a Rutina.
export function MarcarTodosButton() {
  const [pendiente, startTransition] = useTransition();

  return (
    <button
      type="button"
      disabled={pendiente}
      onClick={() =>
        startTransition(async () => {
          try {
            const resultado = await marcarTodosTomadosAction();
            if (resultado.status === "error") {
              toast.error("No se pudo marcar todo como tomado.");
              return;
            }
            // La acción ya actualiza esta pantalla (revalidatePath): sin router.refresh(), que la volvía a pedir entera.
          } catch {
            toast.error("No se pudo marcar todo como tomado.");
          }
        })
      }
      className="flex items-center justify-center gap-1.5 rounded-full bg-chip-teal-bg py-2.5 text-[13px] font-bold text-chip-teal-ink disabled:opacity-60"
    >
      <VitaIcon name="check" size={14} />
      {pendiente ? "Marcando…" : "Marcar todos como tomados"}
    </button>
  );
}
