import { Bloque, Cargando } from "@/components/vita/esqueletos";

// Modo simple: saludo, la tarjeta grande de la toma y la barra de abajo.
export default function CargandoModoSimple() {
  return (
    <Cargando className="px-5 pt-4">
      <Bloque className="h-8 w-48 rounded-full" />
      <Bloque className="mt-6 h-72 w-full rounded-[var(--radius-card)]" />
      <Bloque className="mt-4 h-16 w-full rounded-full" />
    </Cargando>
  );
}
