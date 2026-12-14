import type { ReactNode } from "react";
import { VitaIcon } from "@/lib/vita-icons";
import type { MedicoEstudio, ValorEstudio } from "@/lib/estudios/tipos";
import { MedicosEstudio, ResultadosEstudio } from "@/components/vita/estudio-resultados";
import { BotonCompartir, BotonVerArchivo, BotonVolver, EliminarEstudio } from "./acciones-estudio";

export type DatosDetalle = {
  id: string;
  titulo: string;
  meta: string;
  nombreArchivo: string;
  tipoArchivo: "PDF" | "FOTO";
  url: string | null;
  resumen: string;
  valores: ValorEstudio[];
  medicos?: MedicoEstudio[] | null;
};

export function DetalleEstudio({ datos, puedeEditar, banner }: { datos: DatosDetalle; puedeEditar: boolean; banner?: ReactNode }) {
  const archivo = { nombreArchivo: datos.nombreArchivo, esPdf: datos.tipoArchivo === "PDF", url: datos.url };
  return (
    <>
      <div className="flex items-center gap-3 mt-1.5">
        <BotonVolver />
        <div className="min-w-0">
          <div className="eyebrow text-primary">Estudio</div>
          <h1 className="mt-0.5 font-heading text-2xl font-extrabold tracking-[-0.5px] text-balance">{datos.titulo}</h1>
          {datos.meta && <div className="mt-0.5 text-[12.5px] font-semibold text-subtle">{datos.meta}</div>}
          <MedicosEstudio medicos={datos.medicos} className="mt-1" />
        </div>
      </div>

      {banner}

      <BotonVerArchivo archivo={archivo}>
        <div className="flex h-16 w-[52px] shrink-0 flex-col justify-end gap-1 rounded-[10px] border border-foreground/[0.07] bg-canvas p-[7px]">
          <div className="h-[3px] rounded-sm bg-line" />
          <div className="h-[3px] w-[70%] rounded-sm bg-line" />
          <div className="mt-[3px] text-[9px] font-extrabold tracking-[0.08em] text-slate-brand">{datos.tipoArchivo}</div>
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate font-heading text-[14.5px] font-extrabold tracking-[-0.25px]">{datos.nombreArchivo}</div>
          <div className="mt-0.5 text-[11.5px] font-medium text-subtle">
            {datos.url ? "Tocá para verlo" : "No se pudo generar el enlace al archivo"}
          </div>
        </div>
        <VitaIcon name="chevron-right" size={18} strokeWidth={2.2} className="text-faint" />
      </BotonVerArchivo>

      <div className="rounded-[20px] bg-card p-4 shadow-card">
        <div className="eyebrow text-subtle">Lo que dice</div>
        <p className="mt-1.5 text-[15px] font-bold leading-[1.4] tracking-[-0.2px] text-pretty">{datos.resumen}</p>
        <ResultadosEstudio valores={datos.valores} />
        <p className="mt-3 text-[11.5px] font-medium leading-[1.4] text-subtle">Resumen de vita. No reemplaza la lectura del médico.</p>
      </div>

      <BotonCompartir titulo={datos.titulo} archivo={archivo} />

      {puedeEditar && <EliminarEstudio id={datos.id} />}
    </>
  );
}
