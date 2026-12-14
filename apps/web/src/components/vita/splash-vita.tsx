// Pantalla de carga al abrir la app: vita saludando con la mano.
//
// Es un dibujo SVG (no el personaje 3D): tiene que verse en el primer paint,
// sin esperar el chunk de three.js (~140 KB) ni JavaScript. Imita al 3D
// (cuerpo squircle blanco cálido, brote con hoja teal, ojos, mejillas,
// brazos cápsula) con los mismos tokens `--vita-*`. Las animaciones viven en
// globals.css (`.splash-*`); con reduced-motion queda quieta, sin saludo.
//
// Sin duración fija: la muestra el `loading.tsx` de la raíz mientras el
// servidor arma la pantalla, y se va sola apenas llegan los datos.
export function SplashVita() {
  return (
    <div
      role="status"
      aria-label="Cargando vita"
      className="splash-entrada fixed inset-0 z-50 flex flex-col items-center justify-center gap-5 bg-background px-6"
    >
      <VitaSaludando />
      <div className="flex flex-col items-center gap-1.5">
        <span
          className="font-heading text-[34px] leading-none font-extrabold text-ink"
          style={{ letterSpacing: "-0.06em" }}
        >
          vita<span className="text-amber">.</span>
        </span>
        <span className="text-[15px] font-semibold text-muted-foreground">¡Hola! Ya estoy con vos</span>
      </div>
    </div>
  );
}

function VitaSaludando() {
  return (
    <svg viewBox="0 0 200 220" width={176} height={194} aria-hidden className="overflow-visible"
      style={{ filter: "drop-shadow(0 8px 18px color-mix(in srgb, var(--ink) 12%, transparent))" }}
    >
      <defs>
        <radialGradient id="splash-cuerpo" cx="38%" cy="30%" r="80%">
          <stop offset="0%" style={{ stopColor: "var(--vita-luz-cielo)" }} />
          <stop offset="62%" style={{ stopColor: "var(--vita-cuerpo)" }} />
          <stop offset="100%" style={{ stopColor: "var(--vita-luz-suelo)" }} />
        </radialGradient>
        <radialGradient id="splash-brazo" cx="40%" cy="30%" r="90%">
          <stop offset="0%" style={{ stopColor: "var(--vita-luz-cielo)" }} />
          <stop offset="100%" style={{ stopColor: "var(--vita-luz-suelo)" }} />
        </radialGradient>
      </defs>

      {/* Sombra en el piso: se achica cuando vita sube. */}
      <ellipse className="splash-sombra" cx="100" cy="200" rx="52" ry="7" style={{ fill: "var(--ink)" }} opacity="0.08" />

      <g className="splash-cuerpo">
        {/* Brazo izquierdo, en reposo. */}
        <rect
          x="26"
          y="110"
          width="20"
          height="46"
          rx="10"
          transform="rotate(24 38 114)"
          fill="url(#splash-brazo)"
        />

        {/* Brazo derecho: saluda. Gira desde el hombro. */}
        <g className="splash-brazo-saludo">
          <rect x="152" y="64" width="20" height="52" rx="10" fill="url(#splash-brazo)" />
        </g>

        {/* Brote con hoja. */}
        <g className="splash-brote">
          <path
            d="M100 62 C 99 52, 97 46, 95 38"
            fill="none"
            strokeWidth="4"
            strokeLinecap="round"
            style={{ stroke: "var(--vita-hoja)" }}
          />
          <ellipse cx="110" cy="34" rx="16" ry="7" transform="rotate(-28 110 34)" style={{ fill: "var(--vita-hoja)" }} />
        </g>

        {/* Cuerpo squircle. */}
        <rect x="38" y="60" width="124" height="118" rx="52" fill="url(#splash-cuerpo)" />

        {/* Ojos, con brillo. Parpadean. */}
        <g className="splash-ojos">
          <ellipse cx="80" cy="112" rx="7" ry="10" style={{ fill: "var(--vita-ojos)" }} />
          <ellipse cx="120" cy="112" rx="7" ry="10" style={{ fill: "var(--vita-ojos)" }} />
          <circle cx="82.5" cy="107.5" r="2.4" style={{ fill: "var(--vita-brillo)" }} />
          <circle cx="122.5" cy="107.5" r="2.4" style={{ fill: "var(--vita-brillo)" }} />
        </g>

        {/* Mejillas. */}
        <ellipse cx="66" cy="130" rx="9" ry="5.5" style={{ fill: "var(--vita-blush)" }} opacity="0.45" />
        <ellipse cx="134" cy="130" rx="9" ry="5.5" style={{ fill: "var(--vita-blush)" }} opacity="0.45" />

        {/* Sonrisa. */}
        <path
          d="M90 130 Q100 141 110 130"
          fill="none"
          strokeWidth="3.6"
          strokeLinecap="round"
          style={{ stroke: "var(--vita-ojos)" }}
        />
      </g>
    </svg>
  );
}
