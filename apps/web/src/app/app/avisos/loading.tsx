import { Cargando, EsqueletoEncabezado, EsqueletoFilas } from "@/components/vita/esqueletos";

// Avisos: encabezado y el feed.
export default function CargandoAvisos() {
  return (
    <Cargando>
      <EsqueletoEncabezado />
      <EsqueletoFilas filas={5} className="mt-6" />
    </Cargando>
  );
}
