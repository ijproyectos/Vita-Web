import { SplashVita } from "@/components/vita/splash-vita";

// Splash al abrir la app (y al entrar después del login): envuelve al layout
// de /app, que espera sesión + perfil antes de mostrar nada. Entre pestañas de
// /app no aparece: el layout compartido no se vuelve a montar y cada pestaña
// tiene su propio loading.tsx con esqueletos.
export default function Cargando() {
  return <SplashVita />;
}
