import { Cargando, EsqueletoEncabezado, EsqueletoFilas } from "@/components/vita/esqueletos";

// Familia (y sus pantallas internas): encabezado y personas.
export default function CargandoFamilia() {
  return (
    <Cargando>
      <EsqueletoEncabezado />
      <EsqueletoFilas filas={3} className="mt-6" />
    </Cargando>
  );
}
