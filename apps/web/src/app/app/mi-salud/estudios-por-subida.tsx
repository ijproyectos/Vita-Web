import {
  agruparPorSubida,
  fechaDeEstudioAMostrar,
  hrefEstudios,
  leerPeriodo,
  nombreDeMes,
  periodosDeSubida,
} from "@/lib/estudios/subida";
import type { EstudioConUrl } from "@/lib/estudios/tipos";
import { filaDeEstudio } from "@/lib/registros/feed";
import { fechaDeHoyISO } from "@/lib/rutina/formato";
import { ChipFiltro } from "./chip-filtro";
import { TarjetaRegistro } from "./tarjeta-registro";

const FILA_CHIPS = "-mx-[18px] flex gap-2 overflow-x-auto px-[18px] pb-1 [scrollbar-width:none]";

// Vista "Estudios": agrupada por el día en que se subió cada archivo, con filtro
// por año y mes (`?anio=&mes=`). Solo se ofrecen períodos que tienen estudios.
export function EstudiosPorSubida({
  estudios,
  params,
}: {
  estudios: EstudioConUrl[];
  params: { anio?: string | string[]; mes?: string | string[] };
}) {
  const periodos = periodosDeSubida(estudios);
  const periodo = leerPeriodo(periodos, params);
  const meses = periodos.find((p) => p.anio === periodo.anio)?.meses ?? [];
  const hoy = fechaDeHoyISO();

  return (
    <div className="flex flex-col gap-[13px]">
      <div className="flex flex-col gap-1">
        <nav aria-label="Filtrar por año de carga" className={FILA_CHIPS}>
          <ChipFiltro href={hrefEstudios({ anio: null, mes: null })} activo={!periodo.anio}>
            Todos
          </ChipFiltro>
          {periodos.map((p) => (
            <ChipFiltro key={p.anio} href={hrefEstudios({ anio: p.anio, mes: null })} activo={periodo.anio === p.anio}>
              {p.anio}
            </ChipFiltro>
          ))}
        </nav>
        {periodo.anio && (
          <nav aria-label="Filtrar por mes de carga" className={FILA_CHIPS}>
            <ChipFiltro href={hrefEstudios({ anio: periodo.anio, mes: null })} activo={!periodo.mes}>
              Todo el año
            </ChipFiltro>
            {meses.map((mes) => (
              <ChipFiltro key={mes} href={hrefEstudios({ anio: periodo.anio, mes })} activo={periodo.mes === mes}>
                {nombreDeMes(mes)}
              </ChipFiltro>
            ))}
          </nav>
        )}
      </div>

      {agruparPorSubida(estudios, periodo).map((grupo) => (
        <div key={grupo.fecha}>
          <h3 className="eyebrow px-0.5 pb-2 text-slate-brand">
            <span className="sr-only">Subidos el </span>
            {grupo.titulo}
          </h3>
          <ul className="flex flex-col gap-[9px]">
            {grupo.estudios.map((e) => {
              const fechaEstudio = fechaDeEstudioAMostrar(e);
              return (
                <TarjetaRegistro
                  key={e.id}
                  // La fecha de carga ya la dice el encabezado del grupo.
                  registro={{ ...filaDeEstudio(e, hoy), cuando: "" }}
                  detalle={fechaEstudio ? `Fecha del estudio: ${fechaEstudio}` : undefined}
                />
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}
