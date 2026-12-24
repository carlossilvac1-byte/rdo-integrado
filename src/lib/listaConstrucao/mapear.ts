/**
 * Reconhece a tabela de uma Lista de Construção: acha o cabeçalho (mesmo em
 * várias linhas mescladas), identifica as colunas pelo nome e extrai uma linha
 * por estrutura. O que não é reconhecido vai para "dados", com o nome da coluna.
 */
import type { Aba, Valor } from './xlsx';
import { noBrasil, utmParaLatLon } from './utm';

export const CAMPOS = ['numero', 'operacao', 'progressiva_m', 'utm_e', 'utm_n', 'latitude', 'longitude', 'cota_m', 'deflexao', 'vao_vante_m',
  'tipo', 'altura_util_m', 'altura_total_m', 'extensao_m', 'pe_referencia'] as const;
export type Campo = (typeof CAMPOS)[number];
export type Mapa = Record<Campo, number | null>;

export interface Coluna { indice: number; letra: string; rotulo: string }
export interface Deteccao { aba: string; linhaCabecalho: number; primeiraLinha: number; colunas: Coluna[]; mapa: Mapa; confianca: number }
export interface Estrutura {
  linha: number; numero: string; operacao: string | null; tipo: string | null; progressiva_m: number | null; utm_e: number | null; utm_n: number | null;
  utm_fuso: string | null; latitude: number | null; longitude: number | null; cota_m: number | null; deflexao: string | null; vao_vante_m: number | null;
  altura_util_m: number | null; altura_total_m: number | null; extensao_m: number | null; pe_referencia: string | null; dados: Record<string, Valor>;
}
export interface Extracao { estruturas: Estrutura[]; avisos: string[] }

export const letraColuna = (c: number) => { let s = ''; for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };

export const normalizar = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()
  .replace(/\(\s*VER NOTAS?\s*[\d,\s]+\)/g, ' ').replace(/["“”]/g, ' ').replace(/\s+/g, ' ').trim();

const PADRAO_NUMERO = /^[A-Z]{0,4}[- ]?\d{1,4}([/.-]\d{1,3})?[A-Z]?$/i;
const temTexto = (v: Valor | undefined) => v !== null && v !== undefined && String(v).trim() !== '';

/** Grade com as células mescladas preenchidas (só na faixa do cabeçalho). */
function gradeExpandida(aba: Aba, ate: number): Valor[][] {
  const g = aba.grade.slice(0, ate + 1).map((l) => [...(l ?? [])]);
  for (const m of aba.mescladas) {
    if (m.r1 > ate) continue;
    const v = aba.grade[m.r1]?.[m.c1] ?? null;
    for (let r = m.r1; r <= Math.min(m.r2, ate); r++) for (let c = m.c1; c <= m.c2; c++) (g[r] ??= [])[c] = v;
  }
  return g;
}

const ancora = (s: string) => /NUMERO (DA|DAS|DE) (ESTRUTURA|TORRE)|^ESTRUTURA$|^TORRE$|^N\.? ?(DA )?(ESTRUTURA|TORRE)$/.test(s);

/** Escolhe a aba mais provável (nome com "lista de constru" ou que contém o cabeçalho). */
export function sugerirAba(abas: Aba[]): string | null {
  const porNome = abas.find((a) => /LISTA DE CONSTRU/.test(normalizar(a.nome)));
  if (porNome && detectar(porNome)) return porNome.nome;
  return abas.find((a) => detectar(a))?.nome ?? porNome?.nome ?? null;
}

/** Acha cabeçalho, primeira linha de dados e o mapa de colunas. */
export function detectar(aba: Aba): Deteccao | null {
  const limite = Math.min(aba.grade.length - 1, 60);
  const g = gradeExpandida(aba, limite);
  let linhaAncora = -1, colAncora = -1;
  busca: for (let r = 0; r <= limite; r++) for (let c = 0; c < (g[r]?.length ?? 0); c++) {
    const v = g[r]?.[c];
    if (typeof v === 'string' && ancora(normalizar(v))) { linhaAncora = r; colAncora = c; break busca; }
  }
  if (linhaAncora < 0) return null;

  // Primeira linha de dados: número de estrutura na coluna âncora (ou vizinha "PROJETO") e ao menos 3 números na linha
  const candidatasNumero = [colAncora, colAncora + 1].filter((c) => {
    const rot = normalizar([...new Set(g.slice(linhaAncora, linhaAncora + 4).map((l) => String(l?.[c] ?? '')))].join(' '));
    return !/OPERACAO/.test(rot) || c === colAncora;
  });
  let primeira = -1, colNumero = colAncora;
  for (let r = linhaAncora + 1; r < Math.min(aba.grade.length, linhaAncora + 40) && primeira < 0; r++) {
    const linha = aba.grade[r] ?? [];
    const numeros = linha.filter((v) => typeof v === 'number').length;
    for (const c of candidatasNumero) {
      const v = linha[c];
      if (temTexto(v) && PADRAO_NUMERO.test(String(v).trim()) && numeros >= 3) { primeira = r; colNumero = c; break; }
    }
  }
  if (primeira < 0) return null;

  // Cabeçalho: bloco contíguo de linhas com texto logo acima dos dados (pula a linha de filtro vazia)
  let fim = primeira - 1;
  while (fim > linhaAncora && !(g[fim] ?? []).some(temTexto)) fim--;
  let inicio = fim;
  while (inicio > 0 && (g[inicio - 1] ?? []).some(temTexto) && fim - inicio < 6) inicio--;
  inicio = Math.min(inicio, linhaAncora);
  const largura = Math.max(...aba.grade.slice(inicio, primeira + 50).map((l) => l?.length ?? 0));
  const colunas: Coluna[] = [];
  for (let c = 0; c < largura; c++) {
    const partes: string[] = [];
    for (let r = inicio; r <= fim; r++) {
      const v = g[r]?.[c];
      if (temTexto(v) && !partes.includes(String(v).trim())) partes.push(String(v).trim());
    }
    if (partes.length) colunas.push({ indice: c, letra: letraColuna(c), rotulo: partes.join(' / ') });
  }
  const mapa = mapearColunas(colunas, colNumero);
  const confianca = Object.values(mapa).filter((v) => v !== null).length;
  return { aba: aba.nome, linhaCabecalho: inicio, primeiraLinha: primeira, colunas, mapa, confianca };
}

type Regra = (n: string) => boolean;
const fora = (n: string) => /PONTOS CRITICOS/.test(n);
const ultimo = (n: string) => n.split(/[\s/]+/).filter(Boolean).at(-1) ?? '';
const REGRAS: [Campo, Regra][] = [
  ['operacao', (n) => /OPERACAO/.test(n)],
  ['progressiva_m', (n) => /PROGRESSIVA/.test(n) && !fora(n)],
  ['utm_e', (n) => /UTM|COORDENADA/.test(n) && /^(X|E|ESTE|LESTE|EASTING)$/.test(ultimo(n)) && !fora(n)],
  ['utm_n', (n) => /UTM|COORDENADA/.test(n) && /^(Y|N|NORTE|NORTHING)$/.test(ultimo(n)) && !fora(n)],
  ['latitude', (n) => /\bLATITUDE\b/.test(n) && !fora(n)],
  ['longitude', (n) => /\bLONGITUDE\b/.test(n) && !fora(n)],
  ['cota_m', (n) => /\bCOTA\b/.test(n) && !/PONTO|TOPO|FUNDACAO|CONDUTOR/.test(n) && !fora(n)],
  ['deflexao', (n) => /DEFLEXAO/.test(n)],
  ['vao_vante_m', (n) => /\bVAO\b/.test(n) && !fora(n)],
  ['tipo', (n) => /(^|\/ )TIPO( |$)|TIPO DE (ESTRUTURA|TORRE)/.test(n) && !/FUNDACAO/.test(n)],
  ['altura_util_m', (n) => /ALTURA UTIL/.test(n)],
  ['altura_total_m', (n) => /ALTURA TOTAL/.test(n)],
  ['extensao_m', (n) => /EXTENSAO/.test(n)],
  ['pe_referencia', (n) => /PE DE REFERENCIA/.test(n)],
];

export function mapearColunas(colunas: Coluna[], colNumero: number): Mapa {
  const mapa = Object.fromEntries(CAMPOS.map((c) => [c, null])) as Mapa;
  mapa.numero = colNumero;
  const usadas = new Set([colNumero]);
  for (const [campo, regra] of REGRAS) {
    const col = colunas.find((c) => !usadas.has(c.indice) && regra(normalizar(c.rotulo)));
    if (col) { mapa[campo] = col.indice; usadas.add(col.indice); }
  }
  return mapa;
}

/** "261.538,37" → 261538.37; "10,50" → 10.5; "7.5" → 7.5. Texto sem número → null. */
export function numeroBr(v: Valor): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (v === null || v === undefined) return null;
  let s = String(v).trim().replace(/\s/g, '');
  if (!s) return null;
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

const textoOuNull = (v: Valor) => (temTexto(v) ? String(v).trim() : null);
const arred = (n: number | null, casas: number) => (n === null ? null : Math.round(n * 10 ** casas) / 10 ** casas);

/** Extrai as estruturas com o mapa (detectado ou ajustado) e o fuso UTM escolhido. */
export function extrair(aba: Aba, det: Deteccao, mapa: Mapa, fuso: string | null): Extracao {
  const avisos: string[] = [];
  const estruturas: Estrutura[] = [];
  const vistos = new Map<string, number>();
  const mapeadas = new Set(Object.values(mapa).filter((v): v is number => v !== null));
  const extras = det.colunas.filter((c) => !mapeadas.has(c.indice));
  const zona = fuso ? { n: Number(fuso.slice(0, -1)), h: fuso.slice(-1) as 'N' | 'S' } : null;
  let vazias = 0, foraDoBrasil = 0;
  const v = (linha: Valor[], campo: Campo) => (mapa[campo] === null ? null : linha[mapa[campo]!] ?? null);

  for (let r = det.primeiraLinha; r < aba.grade.length; r++) {
    const linha = aba.grade[r] ?? [];
    const bruto = v(linha, 'numero');
    const primeiraCelula = normalizar(String(linha.find(temTexto) ?? ''));
    if (/^NOTAS?\b|^OBSERVAC/.test(primeiraCelula)) break;
    if (!temTexto(bruto)) { if (linha.some(temTexto)) vazias = 0; else if (++vazias >= 8) break; continue; }
    vazias = 0;
    const numero = String(bruto).trim();
    if (!PADRAO_NUMERO.test(numero) || numero.length > 40) { avisos.push(`Linha ${r + 1}: "${numero.slice(0, 40)}" não parece número de estrutura (ignorada).`); continue; }
    const chave = numero.toUpperCase();
    if (vistos.has(chave)) { avisos.push(`Linha ${r + 1}: estrutura ${numero} repetida (linha ${vistos.get(chave)! + 1}); mantida a primeira.`); continue; }
    vistos.set(chave, r);

    const e = numeroBr(v(linha, 'utm_e')), n = numeroBr(v(linha, 'utm_n'));
    let lat = numeroBr(v(linha, 'latitude')), lon = numeroBr(v(linha, 'longitude'));
    if ((lat === null || lon === null) && e !== null && n !== null && zona) {
      const p = utmParaLatLon(e, n, zona.n, zona.h);
      lat = p.latitude; lon = p.longitude;
    }
    if (lat !== null && lon !== null && !noBrasil(lat, lon)) { foraDoBrasil++; lat = null; lon = null; }
    const dados: Record<string, Valor> = {};
    for (const c of extras) { const x = linha[c.indice]; if (temTexto(x)) dados[c.rotulo.slice(0, 120)] = typeof x === 'string' ? x.trim().slice(0, 500) : x!; }
    estruturas.push({
      linha: r + 1, numero, operacao: textoOuNull(v(linha, 'operacao')), tipo: textoOuNull(v(linha, 'tipo')),
      progressiva_m: arred(numeroBr(v(linha, 'progressiva_m')), 3), utm_e: arred(e, 3), utm_n: arred(n, 3), utm_fuso: e !== null && n !== null ? fuso : null,
      latitude: arred(lat, 7), longitude: arred(lon, 7), cota_m: arred(numeroBr(v(linha, 'cota_m')), 3), deflexao: textoOuNull(v(linha, 'deflexao')),
      vao_vante_m: arred(numeroBr(v(linha, 'vao_vante_m')), 3), altura_util_m: arred(numeroBr(v(linha, 'altura_util_m')), 2),
      altura_total_m: arred(numeroBr(v(linha, 'altura_total_m')), 2), extensao_m: arred(numeroBr(v(linha, 'extensao_m')), 2),
      pe_referencia: textoOuNull(v(linha, 'pe_referencia')), dados,
    });
    if (estruturas.length >= 5000) { avisos.push('Limite de 5.000 estruturas por importação atingido.'); break; }
  }
  if (foraDoBrasil) avisos.push(`${foraDoBrasil} estrutura(s) com coordenada fora do Brasil: confira o fuso UTM (coordenadas não gravadas).`);
  if (mapa.utm_e !== null && !fuso && mapa.latitude === null) avisos.push('Informe o fuso UTM para calcular latitude e longitude.');
  return { estruturas, avisos };
}
