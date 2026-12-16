import "server-only";

import { armarLineas, hayTextoSuficiente, unirPaginas, type PiezaTexto } from "./texto-pdf-logica";

export type ResultadoTextoPdf =
  | { ok: true; texto: string }
  | { ok: false; motivo: "con_contrasena" | "sin_texto" | "error" };

// Tope de páginas leídas: un estudio largo no debe comerse el tiempo de la función.
const MAXIMO_PAGINAS = 30;

/**
 * Saca el texto de un PDF con pdfjs (abre los protegidos por el emisor sin
 * pedir clave). Nunca lanza. Se usa la versión "legacy" (la de Node) y el
 * worker importado acá mismo, así corre en el mismo hilo y el empaquetado
 * del servidor lo incluye.
 */
export async function textoDePdf(bytes: Uint8Array): Promise<ResultadoTextoPdf> {
  let libreriaCargada = false;
  try {
    // pdfjs crea un DOMMatrix al cargarse y en Netlify @napi-rs/canvas (de donde
    // lo toma en Node) no viaja con la función. Sacar texto nunca dibuja, así
    // que alcanza con que la clase exista.
    (globalThis as { DOMMatrix?: unknown }).DOMMatrix ??= class DOMMatrix {};
    const worker = await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
    (globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = worker;
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    libreriaCargada = true;

    const documento = await pdfjs.getDocument({
      // pdfjs se queda con el buffer: se le pasa una copia.
      data: new Uint8Array(bytes),
      isEvalSupported: false,
      disableFontFace: true,
      useSystemFonts: false,
      verbosity: 0,
    }).promise;

    try {
      const paginas: string[][] = [];
      const total = Math.min(documento.numPages, MAXIMO_PAGINAS);
      for (let n = 1; n <= total; n++) {
        const pagina = await documento.getPage(n);
        const contenido = await pagina.getTextContent();
        const piezas: PiezaTexto[] = [];
        for (const item of contenido.items) {
          if ("str" in item) piezas.push({ texto: item.str, x: item.transform[4], y: item.transform[5] });
        }
        paginas.push(armarLineas(piezas));
      }
      const texto = unirPaginas(paginas);
      return hayTextoSuficiente(texto) ? { ok: true, texto } : { ok: false, motivo: "sin_texto" };
    } finally {
      await documento.destroy();
    }
  } catch (e) {
    if (e instanceof Error && e.name === "PasswordException") return { ok: false, motivo: "con_contrasena" };
    // El mensaje solo se registra si falló la carga de pdfjs, antes de tocar el
    // archivo: los errores de lectura pueden citar contenido del documento.
    console.warn(
      "[estudios] no se pudo leer el texto del PDF:",
      e instanceof Error ? e.name : "desconocido",
      e instanceof Error && !libreriaCargada ? e.message.slice(0, 200) : "",
    );
    return { ok: false, motivo: "error" };
  }
}
