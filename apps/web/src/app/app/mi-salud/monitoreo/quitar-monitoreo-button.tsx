"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { quitarMonitoreoAction } from "./actions";

/**
 * "Desactivar": borra el plan (vita deja de avisar); las mediciones ya cargadas
 * quedan y la métrica sigue en Monitoreos marcada "Inactivo". Confirma en una
 * ventana centrada, como eliminar un estudio (pedido 2026-12-13).
 */
export function QuitarMonitoreoButton({ monitoreoId, nombre }: { monitoreoId: string; nombre: string }) {
  const router = useRouter();
  const [confirmando, setConfirmando] = useState(false);
  const [pendiente, iniciar] = useTransition();

  function desactivar() {
    iniciar(async () => {
      try {
        const r = await quitarMonitoreoAction(monitoreoId);
        if (r.status === "error") {
          toast.error(r.message);
          return;
        }
        setConfirmando(false);
        toast.success("Monitoreo desactivado");
        router.refresh();
      } catch {
        toast.error("No se pudo desactivar el monitoreo.");
      }
    });
  }

  return (
    <>
      <button type="button" onClick={() => setConfirmando(true)} className="text-[13px] font-bold text-destructive">
        Desactivar
      </button>
      <Dialog open={confirmando} onOpenChange={(abierto) => !pendiente && setConfirmando(abierto)}>
        <DialogContent showCloseButton={false} className="max-w-[min(340px,calc(100%-2rem))] gap-3 rounded-[24px] bg-card p-5 sm:max-w-[340px]">
          <DialogTitle className="font-heading text-lg font-extrabold tracking-[-0.02em]">¿Desactivar este monitoreo?</DialogTitle>
          <DialogDescription className="text-[13px] font-medium text-slate-brand">
            vita deja de avisar para medir {nombre}. Lo que ya cargaste queda guardado y lo podés volver a activar cuando quieras.
          </DialogDescription>
          <div className="mt-1 flex gap-2">
            <button
              type="button"
              onClick={() => setConfirmando(false)}
              disabled={pendiente}
              className="flex-1 rounded-full border border-foreground/10 bg-transparent p-3 text-[13.5px] font-bold text-slate-brand"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={desactivar}
              disabled={pendiente}
              className="flex-1 rounded-full bg-destructive p-3 text-[13.5px] font-extrabold text-destructive-foreground disabled:opacity-60"
            >
              {pendiente ? "Desactivando…" : "Desactivar"}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
