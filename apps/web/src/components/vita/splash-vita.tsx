// Pantalla de carga al abrir la app: "vita." aparece letra por letra (después
// las letras hacen una ola y el punto ámbar late) y entra vita saludando.
//
// vita es el personaje 3D de la app grabado cuadro por cuadro en un ciclo de
// saludo de 1,6 s (public/vita/saludo.webp, generado con
// scripts/grabar-saludo.mjs): una imagen animada de ~150 KB en vez de cargar three.js (~140 KB gzip + armar
// la escena). Con reducir movimiento se muestra quieta (saludo-quieto.webp)
// y no se anima nada. Las animaciones viven en globals.css (`.splash-*`).
//
// Sin duración fija: la muestra el `loading.tsx` de la raíz mientras el
// servidor arma la pantalla y se va sola apenas llegan los datos.
const LETRAS = ["v", "i", "t", "a"];

export function SplashVita() {
  return (
    <div
      role="status"
      aria-label="Cargando vita"
      className="splash-entrada splash-fondo fixed inset-0 z-50 flex flex-col items-center justify-center px-6"
    >
      <div className="relative size-[176px]">
        <picture>
          <source srcSet="/vita/saludo-quieto.webp" media="(prefers-reduced-motion: reduce)" />
          <img
            src="/vita/saludo.webp"
            alt=""
            width={176}
            height={176}
            fetchPriority="high"
            decoding="async"
            className="splash-vita size-[176px]"
          />
        </picture>
        <span aria-hidden className="splash-destello left-[140px] top-[34px] size-[7px]" style={{ animationDelay: "900ms" }} />
        <span aria-hidden className="splash-destello left-[160px] top-[66px] size-[5px]" style={{ animationDelay: "1150ms" }} />
        <span aria-hidden className="splash-destello left-[20px] top-[52px] size-[5px]" style={{ animationDelay: "1400ms" }} />
      </div>

      <div
        aria-hidden
        className="mt-3 flex font-heading text-[52px] leading-none font-extrabold text-cream"
        style={{ letterSpacing: "-0.06em" }}
      >
        {LETRAS.map((l, n) => (
          <span key={n} className="splash-letra" style={{ animationDelay: `${150 + n * 90}ms, ${1100 + n * 110}ms` }}>
            {l}
          </span>
        ))}
        <span className="splash-letra splash-latido text-amber" style={{ animationDelay: `${150 + LETRAS.length * 90}ms, 1100ms` }}>
          .
        </span>
      </div>
    </div>
  );
}
