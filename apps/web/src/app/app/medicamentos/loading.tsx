import { Cargando, EsqueletoEncabezado, EsqueletoFilas } from "@/components/vita/esqueletos";

// Mis medicamentos: encabezado y la lista de remedios.
export default function CargandoMedicamentos() {
  return (
    <Cargando>
      <EsqueletoEncabezado />
      <EsqueletoFilas filas={4} className="mt-6" />
    </Cargando>
  );
}
