/** Compressão e validação de evidências (fotos e PDFs). */
export const LADO_MAXIMO = 1600;
export const ALVO_BYTES = 300 * 1024;
export const LIMITE_DOCUMENTO = 15 * 1024 * 1024;

export type TipoArquivo = 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';

/** Confere a assinatura real do arquivo (não confia na extensão). */
export function tipoPelaAssinatura(bytes: ArrayBuffer): TipoArquivo | null {
  const b = new Uint8Array(bytes.slice(0, 12));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return 'application/pdf';
  return null;
}

export const extensao = (mime: string) =>
  ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' } as Record<string, string>)[mime] ?? 'bin';

export function dimensoes(largura: number, altura: number, max = LADO_MAXIMO): { w: number; h: number } {
  const escala = Math.min(1, max / Math.max(largura, altura));
  return { w: Math.round(largura * escala), h: Math.round(altura * escala) };
}

function dataUrlParaBytes(url: string): ArrayBuffer {
  const bin = atob(url.split(',')[1] ?? '');
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

async function carregarImagem(arquivo: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(arquivo);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

/** Reduz a foto para lado maior de 1600 px e cerca de 300 KB, em JPEG. */
export async function comprimirFoto(arquivo: Blob): Promise<{ bytes: ArrayBuffer; mime: 'image/jpeg' }> {
  const img = await carregarImagem(arquivo);
  const { w, h } = dimensoes(img.naturalWidth, img.naturalHeight);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas');
  ctx.drawImage(img, 0, 0, w, h);
  let melhor: ArrayBuffer | null = null;
  for (const q of [0.82, 0.72, 0.62, 0.52]) {
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', q));
    // Alguns navegadores falham no toBlob: cai para toDataURL
    const bytes = blob ? await blob.arrayBuffer() : dataUrlParaBytes(canvas.toDataURL('image/jpeg', q));
    melhor = bytes;
    if (bytes.byteLength <= ALVO_BYTES) break;
  }
  if (!melhor || tipoPelaAssinatura(melhor) !== 'image/jpeg') throw new Error('Falha ao comprimir a foto');
  return { bytes: melhor, mime: 'image/jpeg' };
}

/** Prepara um arquivo escolhido: foto comprimida ou PDF validado. */
export async function prepararArquivo(arquivo: File, tipoCampo: 'fotos' | 'documentos') {
  const original = await arquivo.arrayBuffer();
  const tipo = tipoPelaAssinatura(original);
  if (tipoCampo === 'documentos') {
    if (tipo !== 'application/pdf') throw new Error('arquivoInvalido');
    if (original.byteLength > LIMITE_DOCUMENTO) throw new Error('arquivoGrande');
    return { bytes: original, mime: 'application/pdf' as const };
  }
  if (!tipo || tipo === 'application/pdf') throw new Error('arquivoInvalido');
  return comprimirFoto(arquivo);
}

export async function sha256(bytes: ArrayBuffer): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
