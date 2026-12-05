import { Cargando, EsqueletoEncabezado, EsqueletoFilas } from "@/components/vita/esqueletos";

// Mis turnos (y el detalle o la edición de uno): encabezado y lista.
export default function CargandoTurnos() {
  return (
    <Cargando>
      <EsqueletoEncabezado />
      <EsqueletoFilas filas={3} className="mt-6" />
    </Cargando>
  );
}
