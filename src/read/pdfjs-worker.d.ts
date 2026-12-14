/** pdfjs-dist ships no types for its worker module; resuma-parser only imports it so pdfjs can run the worker on the page. */
declare module "pdfjs-dist/legacy/build/pdf.worker.mjs" {
  export const WorkerMessageHandler: unknown;
}
