// The address of the app's copy of pdf.js's worker (scripts/pdf-worker.mjs).
declare module "virtual:pdf-worker" {
  const url: string;
  export default url;
}
