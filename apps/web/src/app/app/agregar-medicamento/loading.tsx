import { Bloque, Cargando, EsqueletoEncabezado } from "@/components/vita/esqueletos";

// Alta de medicamento: encabezado y campos del formulario.
export default function CargandoAgregarMedicamento() {
  return (
    <Cargando>
      <EsqueletoEncabezado />
      <div className="mt-6 space-y-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="space-y-2">
            <Bloque className="h-3 w-24 rounded-full" />
            <Bloque className="h-12 w-full rounded-full" />
          </div>
        ))}
      </div>
    </Cargando>
  );
}
