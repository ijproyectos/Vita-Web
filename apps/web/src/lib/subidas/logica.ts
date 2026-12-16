// Netlify corta los pedidos de más de 6 MB y los binarios viajan en base64: entran unos 4,5 MB. Estos topes dejan
// margen para el resto del formulario. Puro (sin DOM) para poder testearlo.

const MB = 1024 * 1024;

/** Estudio: un archivo por pedido. */
export const MAX_BYTES_ESTUDIO = 4 * MB;
/** Conteo de pastillas: dos fotos en el mismo pedido. */
export const MAX_BYTES_FOTO_BLISTER = 2 * MB;
/** Captura de "Reportar un problema": viaja junto con el texto. */
export const MAX_BYTES_CAPTURA = 3.5 * MB;

export type Escalon = { lado: number; calidad: number };

/** De más a menos detalle; se usa el primero que entra. */
export const ESCALONES: readonly Escalon[] = [
  { lado: 2400, calidad: 0.85 },
  { lado: 2000, calidad: 0.8 },
  { lado: 1600, calidad: 0.75 },
  { lado: 1280, calidad: 0.7 },
  { lado: 1024, calidad: 0.6 },
];

export function dimensionesAcotadas(ancho: number, alto: number, lado: number): { ancho: number; alto: number } {
  const escala = Math.min(1, lado / Math.max(ancho, alto));
  return { ancho: Math.max(1, Math.round(ancho * escala)), alto: Math.max(1, Math.round(alto * escala)) };
}

export const MENSAJE_PDF_GRANDE = "El PDF pesa más de 4 MB y no lo podemos subir. Sacale fotos a las hojas o usá un PDF más chico.";
export const MENSAJE_ARCHIVO_GRANDE = "El archivo es demasiado pesado para subirlo. Probá con una foto JPG más liviana.";
export const MENSAJE_FOTO_ILEGIBLE = "No pudimos preparar esa foto. Probá con otra o sacala de nuevo.";

export type ArchivoPreparado = { ok: true; archivo: File } | { ok: false; mensaje: string };

/** JPEG de `archivo` acotado a ese escalón; null si no se puede leer como imagen. */
export type Codificar = (archivo: File, escalon: Escalon) => Promise<Blob | null>;

/** Deja el archivo dentro de `maximo`: si ya entra no se toca; una imagen se achica; el resto se rechaza. */
export async function prepararArchivo(archivo: File, maximo: number, codificar: Codificar): Promise<ArchivoPreparado> {
  if (archivo.size <= maximo) return { ok: true, archivo };
  if (archivo.type === "application/pdf") return { ok: false, mensaje: MENSAJE_PDF_GRANDE };
  if (!archivo.type.startsWith("image/")) return { ok: false, mensaje: MENSAJE_ARCHIVO_GRANDE };
  for (const escalon of ESCALONES) {
    const jpeg = await codificar(archivo, escalon).catch(() => null);
    if (!jpeg) return { ok: false, mensaje: MENSAJE_FOTO_ILEGIBLE };
    if (jpeg.size <= maximo) {
      const nombre = `${archivo.name.replace(/\.[^.]*$/, "") || "foto"}.jpg`;
      return { ok: true, archivo: new File([jpeg], nombre, { type: "image/jpeg" }) };
    }
  }
  return { ok: false, mensaje: MENSAJE_ARCHIVO_GRANDE };
}
