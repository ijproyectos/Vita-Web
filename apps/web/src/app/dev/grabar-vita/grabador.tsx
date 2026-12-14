"use client";

import { useEffect, useRef } from "react";
import { intencionDe } from "@/components/vita/vita-3d/mapeo-estado";

// Monta el motor 3D directo (sin VitaAvatar) en modo `saludoContinuo` cuando el
// script de grabación llama a window.__montar(), con su reloj ya controlado.
export function Grabador() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    (window as unknown as { __montar: () => void }).__montar = () => {
      import("@/components/vita/vita-3d/motor").then((m) => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        m.crearInstancia({
          canvas,
          size: 220,
          interactivo: false,
          activo: true,
          reducirMovimiento: false,
          intencion: intencionDe("happy"),
          onListo: () => {},
          saludoContinuo: true,
        });
      });
    };
  }, []);
  return <canvas ref={canvasRef} style={{ width: 220, height: 220, display: "block" }} />;
}
