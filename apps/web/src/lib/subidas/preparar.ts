"use client";

import { dimensionesAcotadas, prepararArchivo, type ArchivoPreparado, type Escalon } from "./logica";

// Achica la foto con un canvas. Un <img> ya aplica la orientación EXIF.
async function codificarJpeg(archivo: File, { lado, calidad }: Escalon): Promise<Blob | null> {
  const url = URL.createObjectURL(archivo);
  try {
    const imagen = new Image();
    imagen.src = url;
    await imagen.decode();
    const { ancho, alto } = dimensionesAcotadas(imagen.naturalWidth, imagen.naturalHeight, lado);
    const lienzo = document.createElement("canvas");
    lienzo.width = ancho;
    lienzo.height = alto;
    const ctx = lienzo.getContext("2d");
    if (!ctx) return null;
    // JPEG no tiene transparencia: sin fondo, lo transparente sale negro.
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, ancho, alto);
    ctx.drawImage(imagen, 0, 0, ancho, alto);
    return await new Promise((resolver) => lienzo.toBlob(resolver, "image/jpeg", calidad));
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Archivo listo para subir (ver `prepararArchivo`). Nunca lanza. */
export function prepararParaSubir(archivo: File, maximo: number): Promise<ArchivoPreparado> {
  return prepararArchivo(archivo, maximo, codificarJpeg);
}
