"use client";

import { useEffect, useState } from "react";
import { SplashVita } from "./splash-vita";

// Splash al abrir la app. Va en el layout raíz (fuera del Suspense de
// app/loading.tsx), así está en el primer HTML que manda el servidor y no se
// corta cuando llega la pantalla:
// - La primera vez en la sesión dura como mínimo una vuelta completa
//   (MINIMO_MS: letras, entrada de vita y un saludo) y sigue si los datos tardan.
// - Las siguientes cargas completas (recargar, volver del login con Google)
//   solo aparecen si tardan (ver `.splash-repite` en globals.css).
// - Se va cuando ya no queda la marca `[data-splash-espera]` de app/loading.tsx
//   (llegó la pantalla), con un desvanecido.
// Qué rutas lo muestran y si ya se vio lo decide SCRIPT_SPLASH antes del primer
// pintado (clases en <html>), para que no parpadee.
const MINIMO_MS = 2100;
const SALIDA_MS = 320;
export const CLAVE_SPLASH = "vita_splash_visto";

export const SCRIPT_SPLASH = `try{var d=document.documentElement;if(!/^\\/(app|login|onboarding)(\\/|$)/.test(location.pathname))d.classList.add("sin-splash");else if(sessionStorage.getItem("${CLAVE_SPLASH}"))d.classList.add("splash-repite")}catch(e){}`;

type Fase = "visible" | "saliendo" | "fuera";

export function SplashInicio() {
  const [fase, setFase] = useState<Fase>("visible");

  useEffect(() => {
    const raiz = document.documentElement;
    if (raiz.classList.contains("sin-splash")) {
      const t = setTimeout(() => setFase("fuera"), 0);
      return () => clearTimeout(t);
    }
    const repite = raiz.classList.contains("splash-repite");
    // performance.now() cuenta desde que empezó la carga de la página.
    const minimo = repite ? 0 : MINIMO_MS;
    let salida: ReturnType<typeof setTimeout> | undefined;
    const intervalo = setInterval(() => {
      if (performance.now() < minimo || document.querySelector("[data-splash-espera]")) return;
      clearInterval(intervalo);
      try {
        sessionStorage.setItem(CLAVE_SPLASH, "1");
      } catch {
        /* sin sessionStorage: se vuelve a mostrar entero, no pasa nada */
      }
      setFase("saliendo");
      salida = setTimeout(() => setFase("fuera"), SALIDA_MS);
    }, 100);
    return () => {
      clearInterval(intervalo);
      if (salida) clearTimeout(salida);
    };
  }, []);

  if (fase === "fuera") return null;
  return <SplashVita saliendo={fase === "saliendo"} />;
}
