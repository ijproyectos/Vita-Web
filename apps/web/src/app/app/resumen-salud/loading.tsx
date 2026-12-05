import { Bloque, Cargando, EsqueletoEncabezado } from "@/components/vita/esqueletos";

// Resumen de salud: encabezado y datos.
export default function CargandoResumenSalud() {
  return (
    <Cargando>
      <EsqueletoEncabezado />
      <div className="mt-6 space-y-4">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="space-y-2">
            <Bloque className="h-3 w-24 rounded-full" />
            <Bloque className="h-12 w-full rounded-full" />
          </div>
        ))}
      </div>
    </Cargando>
  );
}
