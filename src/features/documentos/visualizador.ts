/** Leitor de PDF empacotado no app (funciona offline). Versão "legacy": atende iPhones mais antigos. */
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import trabalhador from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

pdfjs.GlobalWorkerOptions.workerSrc = trabalhador;
const abertos = new WeakMap<File, Promise<Awaited<ReturnType<typeof pdfjs.getDocument>['promise']>>>();

export function abrirPdf(arquivo: File) {
  let p = abertos.get(arquivo);
  if (!p) { p = arquivo.arrayBuffer().then((b) => pdfjs.getDocument({ data: new Uint8Array(b) }).promise); abertos.set(arquivo, p); }
  return p;
}
