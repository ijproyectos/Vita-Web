import { notFound } from "next/navigation";
import { Grabador } from "./grabador";

// Solo para generar public/vita/saludo.webp (scripts/grabar-saludo.mjs): monta
// el vita 3D cuando el script lo pide, con el reloj controlado por el script.
export default function Page() {
  const habilitado = process.env.NODE_ENV !== "production" || process.env.NEXT_PUBLIC_ENABLE_TEST_LOGIN === "true";
  if (!habilitado) notFound();
  return <Grabador />;
}
