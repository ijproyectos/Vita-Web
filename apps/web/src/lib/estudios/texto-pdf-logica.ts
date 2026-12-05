// Lógica pura para leer el texto de un PDF protegido (sin pdfjs ni server-only,
// así se testea). Anthropic rechaza los PDF con encriptación, aunque sea solo
// la del emisor (se abren sin clave): para esos se manda el texto en su lugar.

/** Un pedacito de texto con su posición en la página (lo que devuelve pdfjs). */
export type PiezaTexto = { texto: string; x: number; y: number };

// Dos piezas con alturas a menos de esta distancia (en puntos) van en el mismo renglón.
const TOLERANCIA_Y = 3;

/** True si el PDF declara encriptación (marca /Encrypt en el trailer, que nunca va cifrada). */
export function esPdfProtegido(bytes: Uint8Array): boolean {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).includes("/Encrypt");
}

/**
 * Rearma los renglones de una página: agrupa por altura (de arriba hacia abajo)
 * y ordena cada renglón de izquierda a derecha, así una fila de laboratorio
 * queda junta ("Hemoglobina  15,2  g/dL  11,7-14,9").
 */
export function armarLineas(piezas: PiezaTexto[]): string[] {
  const visibles = piezas.filter((p) => p.texto.trim() !== "").sort((a, b) => b.y - a.y || a.x - b.x);
  const renglones: PiezaTexto[][] = [];
  for (const pieza of visibles) {
    const ultimo = renglones[renglones.length - 1];
    if (ultimo && Math.abs(ultimo[0].y - pieza.y) <= TOLERANCIA_Y) ultimo.push(pieza);
    else renglones.push([pieza]);
  }
  return renglones.map((r) =>
    r
      .sort((a, b) => a.x - b.x)
      .map((p) => p.texto.trim())
      .join("  ")
  );
}

/**
 * Une las páginas en un solo texto y saca los renglones que se repiten en
 * TODAS las páginas (membrete, datos del paciente): con más de una página
 * ahorran tokens y no aportan nada. La primera página los conserva.
 */
export function unirPaginas(paginas: string[][]): string {
  if (paginas.length === 0) return "";
  const repetidos =
    paginas.length > 1
      ? new Set(paginas[0].filter((linea) => paginas.every((p) => p.includes(linea))))
      : new Set<string>();
  return paginas
    .map((lineas, i) => {
      const cuerpo = i === 0 ? lineas : lineas.filter((l) => !repetidos.has(l));
      return `--- Página ${i + 1} ---\n${cuerpo.join("\n")}`;
    })
    .join("\n\n");
}

// Menos letras que esto en todo el documento = PDF escaneado (fotos de hojas, sin texto).
export const MINIMO_CARACTERES_TEXTO = 40;

/** True si el texto alcanza para analizar (descarta PDF escaneados). */
export function hayTextoSuficiente(texto: string): boolean {
  return texto.replace(/--- Página \d+ ---/g, "").replace(/\s+/g, "").length >= MINIMO_CARACTERES_TEXTO;
}
