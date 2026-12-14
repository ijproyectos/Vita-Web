// Mientras el servidor arma la primera pantalla (el layout de /app espera
// sesión + perfil): fondo liso con la marca que espera SplashInicio para irse.
// El splash en sí vive en el layout raíz, así no se corta cuando esto se va.
export default function Cargando() {
  return <div data-splash-espera aria-hidden className="min-h-screen w-full bg-background" />;
}
