import { describe, expect, it, vi } from "vitest";
import {
  dimensionesAcotadas,
  ESCALONES,
  MAX_BYTES_ESTUDIO,
  MAX_BYTES_FOTO_BLISTER,
  MENSAJE_FOTO_ILEGIBLE,
  MENSAJE_PDF_GRANDE,
  prepararArchivo,
} from "./logica";

const archivo = (bytes: number, type: string, nombre = "foto.heic") => new File([new Uint8Array(bytes)], nombre, { type });

describe("prepararArchivo", () => {
  it("no toca lo que ya entra", async () => {
    const original = archivo(100, "application/pdf");
    const codificar = vi.fn();
    expect(await prepararArchivo(original, 100, codificar)).toEqual({ ok: true, archivo: original });
    expect(codificar).not.toHaveBeenCalled();
  });

  it("rechaza un PDF grande sin intentar achicarlo", async () => {
    const codificar = vi.fn();
    expect(await prepararArchivo(archivo(101, "application/pdf"), 100, codificar)).toEqual({ ok: false, mensaje: MENSAJE_PDF_GRANDE });
    expect(codificar).not.toHaveBeenCalled();
  });

  it("baja escalones hasta que la foto entra y la devuelve como JPEG", async () => {
    const tamanios = [300, 200, 90];
    const codificar = vi.fn(async () => new Blob([new Uint8Array(tamanios.shift()!)]));
    const r = await prepararArchivo(archivo(500, "image/heic"), 100, codificar);
    expect(codificar).toHaveBeenCalledTimes(3);
    expect(r.ok && [r.archivo.name, r.archivo.type, r.archivo.size]).toEqual(["foto.jpg", "image/jpeg", 90]);
  });

  it("una imagen que no se puede leer da mensaje", async () => {
    const r = await prepararArchivo(archivo(500, "image/heic"), 100, async () => {
      throw new Error("no decodifica");
    });
    expect(r).toEqual({ ok: false, mensaje: MENSAJE_FOTO_ILEGIBLE });
  });

  it("si ni el último escalón entra, rechaza", async () => {
    const codificar = vi.fn(async () => new Blob([new Uint8Array(200)]));
    expect((await prepararArchivo(archivo(500, "image/png"), 100, codificar)).ok).toBe(false);
    expect(codificar).toHaveBeenCalledTimes(ESCALONES.length);
  });

  it("los topes entran en el pedido de Netlify (6 MB en base64)", () => {
    for (const total of [MAX_BYTES_ESTUDIO, 2 * MAX_BYTES_FOTO_BLISTER]) {
      expect((total * 4) / 3).toBeLessThan(6 * 1024 * 1024);
    }
  });

  it("dimensionesAcotadas respeta la proporción y no agranda", () => {
    expect(dimensionesAcotadas(4000, 3000, 2000)).toEqual({ ancho: 2000, alto: 1500 });
    expect(dimensionesAcotadas(800, 600, 2000)).toEqual({ ancho: 800, alto: 600 });
  });
});
