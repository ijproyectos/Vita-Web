import { describe, expect, it } from "vitest";
import type { EstudioConUrl } from "@/lib/estudios/tipos";
import { armarFeed } from "./feed";

const estudio = (extra: Partial<EstudioConUrl> = {}): EstudioConUrl => ({
  id: "1",
  usuario_id: "u",
  tipo: "Análisis",
  fecha: null,
  resumen: null,
  valores: [],
  archivo_path: "u/1.pdf",
  archivo_tipo: "application/pdf",
  estado: "listo",
  created_at: "2026-12-04T01:00:00+00:00", // 3 de diciembre, 22:00 en Argentina
  urlFirmada: null,
  ...extra,
});

const filaDe = (e: EstudioConUrl, hoy: string) =>
  armarFeed({ estudios: [e], mediciones: [], consultas: [], vacunas: [], hoy })[0];

describe("armarFeed: estudios", () => {
  it('dice "Cargado hoy" solo si se subió hoy en Argentina', () => {
    expect(filaDe(estudio(), "2026-12-03").sub).toBe("Cargado hoy");
    expect(filaDe(estudio(), "2026-12-04").sub).toBe("Cargado el 03 dic 2026");
  });
  it("sin fecha del estudio usa el día de subida en Argentina", () => {
    const fila = filaDe(estudio(), "2026-12-04");
    expect(fila.cuando).toBe("03 dic");
    expect(fila.orden).toBe("2026-12-03|2026-12-04T01:00:00+00:00");
  });
  it("con fecha del estudio la respeta", () => {
    expect(filaDe(estudio({ fecha: "2025-04-16" }), "2026-12-04").cuando).toBe("16 abr");
  });
  it("el resumen y el error tienen prioridad sobre la fecha de carga", () => {
    expect(filaDe(estudio({ resumen: "Todo bien" }), "2026-12-04").sub).toBe("Todo bien");
    expect(filaDe(estudio({ estado: "error" }), "2026-12-04").sub).toBe("vita no pudo leer los datos; el archivo quedó guardado");
  });
});
