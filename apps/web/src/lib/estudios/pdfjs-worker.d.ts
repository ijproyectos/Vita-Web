// pdfjs-dist no trae tipos para su worker; solo se importa para registrarlo
// en el mismo hilo (ver texto-pdf.ts).
declare module "pdfjs-dist/legacy/build/pdf.worker.mjs" {
  export const WorkerMessageHandler: unknown;
}
