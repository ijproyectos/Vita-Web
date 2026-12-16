import { notFound } from "next/navigation";
import { SplashVita } from "@/components/vita/splash-vita";

// Vista previa del splash sin login ni espera. Solo dev/test: 404 en
// producción salvo NEXT_PUBLIC_ENABLE_TEST_LOGIN === "true".
export default function Page() {
  const habilitado = process.env.NODE_ENV !== "production" || process.env.NEXT_PUBLIC_ENABLE_TEST_LOGIN === "true";
  if (!habilitado) notFound();
  return <SplashVita />;
}
