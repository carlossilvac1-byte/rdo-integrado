/**
 * Leitor mínimo de .xlsx (Office Open XML): descompacta com fflate e lê o XML
 * com o DOMParser do navegador. Lê valores (não fórmulas) e células mescladas.
 * Sem biblioteca de planilha de terceiros (evita as falhas conhecidas delas).
 */
import { unzipSync } from 'fflate';

export type Valor = string | number | null;
export interface Mescla { r1: number; c1: number; r2: number; c2: number }
export interface Aba { nome: string; grade: Valor[][]; mescladas: Mescla[] }

const LIMITE_DESCOMPACTADO = 80 * 1024 * 1024;
const LIMITE_LINHAS = 20000;
const LIMITE_COLUNAS = 300;

export class ErroPlanilha extends Error { override name = 'ErroPlanilha'; }

/** "AB12" → { r: 11, c: 27 } (base zero). */
export function referencia(ref: string): { r: number; c: number } {
  const m = /^([A-Z]+)(\d+)$/.exec(ref.toUpperCase().replace(/\$/g, ''));
  if (!m) throw new ErroPlanilha(`Referência inválida: ${ref}`);
  let c = 0;
  for (const ch of m[1]!) c = c * 26 + (ch.charCodeAt(0) - 64);
  return { r: Number(m[2]) - 1, c: c - 1 };
}

const porNome = (raiz: Document | Element, nome: string) => Array.from(raiz.getElementsByTagNameNS('*', nome));
const texto = (el: Element | undefined) => (el ? porNome(el, 't').map((t) => t.textContent ?? '').join('') : '');

function xml(arquivos: Record<string, Uint8Array>, caminho: string): Document | null {
  const bytes = arquivos[caminho];
  if (!bytes) return null;
  const doc = new DOMParser().parseFromString(new TextDecoder('utf-8').decode(bytes), 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new ErroPlanilha(`Arquivo interno inválido: ${caminho}`);
  return doc;
}

/** Lê todas as abas (nome, grade de valores e mesclas). */
export function lerXlsx(conteudo: ArrayBuffer | Uint8Array): Aba[] {
  const bytes = conteudo instanceof Uint8Array ? conteudo : new Uint8Array(conteudo);
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new ErroPlanilha('O arquivo não é .xlsx. No Excel, use "Salvar como" > Pasta de Trabalho do Excel (.xlsx).');
  let total = 0;
  let arquivos: Record<string, Uint8Array>;
  try {
    arquivos = unzipSync(bytes, {
      filter: (f) => {
        if (!/^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(f.name)) return false;
        total += f.originalSize;
        if (total > LIMITE_DESCOMPACTADO) throw new ErroPlanilha('Planilha grande demais para importar.');
        return true;
      },
    });
  } catch (e) {
    if (e instanceof ErroPlanilha) throw e;
    throw new ErroPlanilha('Não foi possível abrir a planilha (arquivo corrompido ou protegido por senha).');
  }
  const wb = xml(arquivos, 'xl/workbook.xml');
  if (!wb) throw new ErroPlanilha('Planilha sem pasta de trabalho.');
  const rels = xml(arquivos, 'xl/_rels/workbook.xml.rels');
  const alvo = new Map(rels ? porNome(rels, 'Relationship').map((r) => [r.getAttribute('Id'), r.getAttribute('Target') ?? '']) : []);
  const compartilhadas = (() => { const d = xml(arquivos, 'xl/sharedStrings.xml'); return d ? porNome(d, 'si').map((si) => texto(si)) : []; })();

  return porNome(wb, 'sheet').map((s, i) => {
    const nome = s.getAttribute('name') ?? `Aba ${i + 1}`;
    const rid = s.getAttribute('r:id') ?? s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
    let destino = (rid && alvo.get(rid)) || `worksheets/sheet${i + 1}.xml`;
    destino = destino.replace(/^\/?xl\//, '').replace(/^\//, '');
    const doc = xml(arquivos, `xl/${destino}`);
    const grade: Valor[][] = [];
    const mescladas: Mescla[] = [];
    if (doc) {
      for (const c of porNome(doc, 'c')) {
        const ref = c.getAttribute('r');
        if (!ref) continue;
        const { r, c: col } = referencia(ref);
        if (r >= LIMITE_LINHAS || col >= LIMITE_COLUNAS) continue;
        const t = c.getAttribute('t');
        const v = porNome(c, 'v')[0]?.textContent ?? null;
        let valor: Valor = null;
        if (t === 's') valor = v === null ? null : compartilhadas[Number(v)] ?? null;
        else if (t === 'inlineStr') valor = texto(porNome(c, 'is')[0]);
        else if (t === 'str' || t === 'e') valor = v;
        else if (t === 'b') valor = v === '1' ? 'VERDADEIRO' : 'FALSO';
        else if (v !== null && v !== '') valor = Number.isFinite(Number(v)) ? Number(v) : v;
        if (valor === '') valor = null;
        if (valor === null) continue;
        (grade[r] ??= [])[col] = valor;
      }
      for (const mc of porNome(doc, 'mergeCell')) {
        const [a, b] = (mc.getAttribute('ref') ?? '').split(':');
        if (!a || !b) continue;
        const p = referencia(a), q = referencia(b);
        mescladas.push({ r1: p.r, c1: p.c, r2: q.r, c2: q.c });
      }
    }
    for (let r = 0; r < grade.length; r++) grade[r] ??= [];
    return { nome, grade, mescladas };
  });
}
