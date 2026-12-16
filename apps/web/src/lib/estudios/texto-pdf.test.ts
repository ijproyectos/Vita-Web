import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

// En Netlify @napi-rs/canvas no viaja con la función: se reproduce haciendo que
// el require interno de pdfjs falle para ese paquete.
const moduloReal = process.getBuiltinModule("module");
const original = process.getBuiltinModule.bind(process);
let canvasPedido = false;
const espia = vi.spyOn(process, "getBuiltinModule").mockImplementation(((id: string) => {
  if (id !== "module") return original(id);
  return {
    ...moduloReal,
    createRequire: (desde: string | URL) => {
      const requerir = moduloReal.createRequire(desde);
      return (paquete: string) => {
        if (paquete !== "@napi-rs/canvas") return requerir(paquete);
        canvasPedido = true;
        throw new Error("Cannot find module '@napi-rs/canvas'");
      };
    },
  };
}) as typeof process.getBuiltinModule);

afterAll(() => espia.mockRestore());

// PDF sintético de una página, con su tabla xref.
function pdfDePrueba(lineas: string[]): Uint8Array {
  const contenido = lineas.map((l, i) => `BT /F1 12 Tf 50 ${780 - i * 20} Td (${l}) Tj ET`).join("\n");
  const objetos = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${contenido.length} >>\nstream\n${contenido}\nendstream`,
  ];
  let pdf = "%PDF-1.7\n";
  const posiciones = objetos.map((objeto, i) => {
    const posicion = pdf.length;
    pdf += `${i + 1} 0 obj\n${objeto}\nendobj\n`;
    return posicion;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n`;
  pdf += posiciones.map((p) => `${String(p).padStart(10, "0")} 00000 n \n`).join("");
  pdf += `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(pdf);
}

describe("textoDePdf sin @napi-rs/canvas", () => {
  it("extrae el texto igual", async () => {
    const { textoDePdf } = await import("./texto-pdf");

    const resultado = await textoDePdf(
      pdfDePrueba([
        "Hemoglobina 15.2 g/dL referencia 11.7 - 14.9 laboratorio sintetico",
        "Glucosa 90 mg/dL referencia 70 - 110 muestra de prueba",
      ]),
    );

    expect(canvasPedido).toBe(true);
    expect(resultado).toEqual({ ok: true, texto: expect.stringContaining("Hemoglobina 15.2 g/dL") });
  });
});
