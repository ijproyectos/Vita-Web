import { Cargando, EsqueletoEncabezado, EsqueletoFilas } from "@/components/vita/esqueletos";

// Condiciones y alergias: encabezado y lista.
export default function CargandoCondiciones() {
  return (
    <Cargando>
      <EsqueletoEncabezado />
      <EsqueletoFilas filas={3} className="mt-6" />
    </Cargando>
  );
}
