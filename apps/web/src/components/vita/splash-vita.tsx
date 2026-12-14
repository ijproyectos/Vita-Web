// Pantalla de carga al abrir la app: "¡Hola, soy vita!" aparece letra por
// letra (después las letras hacen una ola) y entra vita saludando.
//
// vita es el personaje 3D de la app grabado cuadro por cuadro en un ciclo de
// saludo de 1,6 s (public/vita/saludo.webp, generado con
// scripts/grabar-saludo.mjs): una imagen animada de ~150 KB en vez de cargar three.js (~140 KB gzip + armar
// la escena). Con reducir movimiento se muestra quieta (saludo-quieto.webp)
// y no se anima nada. Las animaciones viven en globals.css (`.splash-*`).
//
// La muestra `SplashInicio` (splash-inicio.tsx) al abrir la app.
const FRASE = "¡Hola, soy vita!";
// Cada letra por separado (para la entrada y la ola); "vita" va más gruesa.
const INICIO_VITA = FRASE.indexOf("vita");
const LETRAS = [...FRASE].map((c, n) => ({ c, n, vita: n >= INICIO_VITA && n < INICIO_VITA + 4 }));

export function SplashVita({ saliendo = false }: { saliendo?: boolean }) {
  return (
    <div
      role="status"
      aria-label="¡Hola, soy vita! Cargando"
      className={`splash-capa splash-fondo fixed inset-0 z-[100] flex flex-col items-center justify-center px-6 ${saliendo ? "splash-saliendo" : ""}`}
    >
      <div className="relative size-[204px]">
        <picture>
          <source srcSet="/vita/saludo-quieto.webp" media="(prefers-reduced-motion: reduce)" />
          <img
            src="/vita/saludo.webp"
            alt=""
            width={204}
            height={204}
            fetchPriority="high"
            decoding="async"
            className="splash-vita size-[204px]"
          />
        </picture>
        <span aria-hidden className="splash-destello left-[156px] top-[44px] size-[7px]" style={{ animationDelay: "900ms" }} />
        <span aria-hidden className="splash-destello left-[176px] top-[74px] size-[5px]" style={{ animationDelay: "1150ms" }} />
        <span aria-hidden className="splash-destello left-[32px] top-[62px] size-[5px]" style={{ animationDelay: "1400ms" }} />
      </div>

      <p
        aria-hidden
        className="mt-4 font-heading text-[34px] leading-none font-bold whitespace-pre text-cream"
        style={{ letterSpacing: "-0.04em" }}
      >
        {LETRAS.map(({ c, vita, n }) => (
          <span
            key={n}
            className={vita ? "splash-letra font-extrabold" : "splash-letra"}
            style={{ animationDelay: `${150 + n * 45}ms, ${1100 + n * 70}ms` }}
          >
            {c}
          </span>
        ))}
      </p>
    </div>
  );
}
