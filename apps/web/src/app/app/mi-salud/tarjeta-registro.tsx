import Link from "next/link";
import { VitaIcon } from "@/lib/vita-icons";
import type { CategoriaRegistro, RegistroSalud } from "@/lib/registros/tipos";
import { cn } from "@/lib/utils";

// Mismo mapa de categorías del diseño (catMeta, D:4867).
const CAT_META: Record<CategoriaRegistro, { icono: string; clases: string }> = {
  estudio: { icono: "vial", clases: "bg-chip-teal-bg text-chip-teal-ink" },
  medicion: { icono: "chart", clases: "bg-chip-violet-bg text-chip-violet-ink" },
  consulta: { icono: "stethoscope", clases: "bg-chip-amber-bg text-chip-amber-ink" },
  vacuna: { icono: "syringe", clases: "bg-chip-rose-bg text-chip-rose-ink" },
};

export function TarjetaRegistro({ registro: r, detalle }: { registro: RegistroSalud; detalle?: string }) {
  const meta = CAT_META[r.cat];
  const contenido = (
    <>
      <div className={cn("flex size-10 shrink-0 items-center justify-center rounded-[13px]", meta.clases)}>
        <VitaIcon name={meta.icono} size={18} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <div className="truncate font-heading text-[14.5px] font-extrabold tracking-[-0.25px]">{r.titulo}</div>
          {r.cuando && <div className="shrink-0 text-[11px] font-semibold tabular-nums text-subtle">{r.cuando}</div>}
        </div>
        <div className="mt-[3px] text-[11.5px] font-medium text-subtle">{r.sub}</div>
        {detalle && <div className="mt-[3px] text-[11.5px] font-semibold tabular-nums text-slate-brand">{detalle}</div>}
        <div className="mt-[9px] flex flex-wrap items-center gap-[7px]">
          {r.adjunto && (
            <div className="inline-flex items-center gap-1.5 rounded-full bg-canvas px-2.5 py-1 text-[11px] font-bold text-slate-brand">
              <VitaIcon name="paperclip" size={11} strokeWidth={2.2} />
              {r.adjunto}
            </div>
          )}
          <div className="text-[10.5px] font-bold uppercase tracking-[0.06em] text-faint">· {r.origen === "vita" ? "vita" : "manual"}</div>
        </div>
      </div>
    </>
  );
  return (
    <li>
      {r.href ? (
        <Link href={r.href} className="flex items-start gap-3 rounded-[16px] bg-card p-3.5 shadow-item">
          {contenido}
        </Link>
      ) : (
        <div className="flex items-start gap-3 rounded-[16px] bg-card p-3.5 shadow-item">{contenido}</div>
      )}
    </li>
  );
}
