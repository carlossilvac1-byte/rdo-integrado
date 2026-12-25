/**
 * Base visual comum dos PDFs do RDO (padrão de documento de obra, como as
 * planilhas de RDO das construtoras): grade com bordas, faixas cinza de seção,
 * cabeçalho de contrato em todas as páginas, tabelas que repetem o cabeçalho
 * ao quebrar página, grade de fotos numeradas e quadro de assinaturas.
 */
import { jsPDF } from 'jspdf';
import type { ClimaRdo } from './construtora';
import type { ImagemRel } from './pdf';
import type { Textos } from './modelo';

export type Cor = [number, number, number];
export const PRETO: Cor = [20, 20, 20];
export const CINZA: Cor = [235, 237, 240];
export const CINZA2: Cor = [208, 213, 220];
export const SUAVE: Cor = [95, 100, 112];
export const MARINHO: Cor = [32, 54, 75];

export interface CabecalhoDoc {
  organizacao: string;
  titulo: string;          // "RDO - RELATÓRIO DIÁRIO DE OBRA"
  subtitulo?: string;      // "RELATÓRIO INDIVIDUAL DO FISCAL - ENGENHARIA"
  numero: string; data: string; diaSemana: string;
  /** Três linhas: [rótulo, valor] | coluna do meio (opcional) | coluna da direita. */
  linhas: [[string, string], [string, string] | null, [string, string]][];
  clima: { manha: ClimaRdo; tarde: ClimaRdo; pluviometria: string; horario: string };
  rodapeEsq: string;
  codigo?: string | null; revisao?: string | null;
  logoEsquerda?: ImagemRel | null; logoDireita?: ImagemRel | null;
}

export type Alinhar = 'l' | 'c' | 'r';
export interface LinhaTabela { celulas: string[]; grupo?: boolean; destaque?: Cor }

export class Folha {
  readonly doc: jsPDF;
  readonly L = 210; readonly A = 297; readonly M = 10; readonly W = 190;
  readonly CAB = 56; readonly BASE = 297 - 15;
  y = 56;

  constructor(private readonly tx: Textos, comprimir = true) {
    this.doc = new jsPDF({ unit: 'mm', format: 'a4', compress: comprimir });
  }

  fonte(tam: number, estilo: 'normal' | 'bold' | 'italic' = 'normal', cor: Cor = PRETO) {
    this.doc.setFont('helvetica', estilo); this.doc.setFontSize(tam); this.doc.setTextColor(...cor);
  }
  quebrar(t: string, w: number): string[] { return this.doc.splitTextToSize(t || '', w) as string[]; }
  nova() { this.doc.addPage(); this.y = this.CAB; }
  garantir(h: number) { if (this.y + h > this.BASE) this.nova(); }
  caixa(x: number, y: number, w: number, h: number, fill?: Cor) {
    const d = this.doc; d.setDrawColor(70, 70, 70); d.setLineWidth(0.2);
    if (fill) { d.setFillColor(...fill); d.rect(x, y, w, h, 'FD'); } else d.rect(x, y, w, h);
  }
  /** Imagem centralizada na moldura, sem distorcer. */
  imagem(im: ImagemRel, x: number, y: number, w: number, h: number) {
    const k = Math.min(w / im.w, h / im.h);
    this.doc.addImage(im.dataUrl, im.formato ?? 'JPEG', x + (w - im.w * k) / 2, y + (h - im.h * k) / 2, im.w * k, im.h * k, undefined, 'FAST');
  }
  espaco(h = 3) { this.y += h; }

  /** Faixa de seção (cinza, título centralizado). Reserva espaço para não ficar sozinha no pé. */
  faixa(texto: string, h = 6, reserva = 14) {
    this.garantir(h + reserva);
    this.caixa(this.M, this.y, this.W, h, CINZA2);
    this.fonte(8.5, 'bold'); this.doc.text(texto.toUpperCase(), this.L / 2, this.y + h / 2 + 1.2, { align: 'center' });
    this.y += h;
  }

  /** Subfaixa à esquerda (ex.: "1. Produção diária" + responsável à direita). */
  subfaixa(esq: string, dir = '', fill: Cor = CINZA) {
    this.garantir(5 + 10);
    this.caixa(this.M, this.y, this.W, 5, fill);
    this.fonte(8, 'bold'); this.doc.text(this.quebrar(esq, this.W * 0.6)[0] ?? '', this.M + 1.5, this.y + 3.5);
    if (dir) { this.fonte(7, 'normal', SUAVE); this.doc.text(this.quebrar(dir, this.W * 0.38)[0] ?? '', this.M + this.W - 1.5, this.y + 3.5, { align: 'right' }); }
    this.y += 5;
  }

  tabela(cab: string[], larg: number[], linhas: LinhaTabela[], alinhar: Alinhar[], x0 = this.M) {
    const d = this.doc;
    const xs = larg.reduce<number[]>((a, _w, i) => [...a, i === 0 ? x0 : a[i - 1]! + larg[i - 1]!], []);
    const total = larg.reduce((a, b) => a + b, 0);
    const cabecalho = () => {
      this.fonte(6.8, 'bold');
      const tc = cab.map((c, i) => this.quebrar(c.toUpperCase(), larg[i]! - 2));
      const hc = Math.max(5.5, ...tc.map((t) => t.length * 2.9 + 2.4));
      this.caixa(x0, this.y, total, hc, CINZA);
      this.fonte(6.8, 'bold');
      tc.forEach((t, i) => {
        if (i > 0) d.line(xs[i]!, this.y, xs[i]!, this.y + hc);
        d.text(t, alinhar[i] === 'l' ? xs[i]! + 1.5 : xs[i]! + larg[i]! / 2, this.y + 3.6, { align: alinhar[i] === 'l' ? 'left' : 'center' });
      });
      this.y += hc;
    };
    this.garantir(12); cabecalho();
    const altura = (l: LinhaTabela) => { this.fonte(7.5, l.grupo ? 'bold' : 'normal'); return Math.max(4.8, ...l.celulas.map((c, i) => this.quebrar(c, larg[i]! - 3).length * 3.3 + 1.5)); };
    for (const [n, l] of linhas.entries()) {
      const prox = l.grupo && linhas[n + 1] && !linhas[n + 1]!.grupo ? altura(linhas[n + 1]!) : 0;   // título de grupo acompanha a primeira linha
      this.fonte(7.5, l.grupo ? 'bold' : 'normal');
      const cel = l.celulas.map((c, i) => this.quebrar(c, larg[i]! - 3));
      const h = Math.max(4.8, ...cel.map((c) => c.length * 3.3 + 1.5));
      if (this.y + h + prox > this.BASE) { this.nova(); cabecalho(); this.fonte(7.5, l.grupo ? 'bold' : 'normal'); }
      this.caixa(x0, this.y, total, h, l.grupo ? CINZA : l.destaque);
      cel.forEach((c, i) => {
        if (i > 0 && !l.grupo) d.line(xs[i]!, this.y, xs[i]!, this.y + h);
        const tx0 = alinhar[i] === 'l' ? xs[i]! + 1.5 : alinhar[i] === 'r' ? xs[i]! + larg[i]! - 1.5 : xs[i]! + larg[i]! / 2;
        d.text(c, tx0, this.y + 3.4, { align: alinhar[i] === 'l' ? 'left' : alinhar[i] === 'r' ? 'right' : 'center' });
      });
      this.y += h;
    }
  }

  /**
   * Campos de um formulário em grade (rótulo | valor | rótulo | valor), como numa
   * planilha. Valores longos ou com várias linhas ocupam a largura toda.
   */
  campos(pares: { rotulo: string; valor: string }[]) {
    const d = this.doc; const W = this.W, M = this.M;
    const rot = 32, metade = W / 2;
    const longo = (p: { valor: string }) => p.valor.length > 42 || p.valor.includes('\n');
    const linhas: { rotulo: string; valor: string }[][] = [];
    let fila: { rotulo: string; valor: string }[] = [];
    for (const p of pares) {
      if (longo(p)) { if (fila.length) { linhas.push(fila); fila = []; } linhas.push([p]); continue; }
      fila.push(p); if (fila.length === 2) { linhas.push(fila); fila = []; }
    }
    if (fila.length) linhas.push(fila);
    for (const l of linhas) {
      const larguraValor = l.length === 1 && longo(l[0]!) ? W - rot - 3 : metade - rot - 3;
      this.fonte(7.5);
      const vs = l.map((p) => this.quebrar(p.valor, larguraValor));
      this.fonte(7, 'bold');
      const rs = l.map((p) => this.quebrar(p.rotulo, rot - 2));
      const h = Math.max(4.8, ...vs.map((v) => v.length * 3.3 + 1.5), ...rs.map((r) => r.length * 3.1 + 1.5));
      this.garantir(h);
      const cheia = l.length === 1 && longo(l[0]!);
      l.forEach((_p, i) => {
        const x = M + i * metade; const w = cheia ? W : metade;
        this.caixa(x, this.y, rot, h, CINZA); this.caixa(x + rot, this.y, w - rot, h);
        this.fonte(7, 'bold', SUAVE); d.text(rs[i]!, x + 1.2, this.y + 3.3);
        this.fonte(7.5); d.text(vs[i]!, x + rot + 1.5, this.y + 3.4);
      });
      if (l.length === 1 && !cheia) { this.caixa(M + metade, this.y, metade, h); }
      this.y += h;
    }
  }

  blocoTexto(rotulo: string, texto: string) {
    const d = this.doc;
    this.fonte(8);
    const ls = this.quebrar(texto || '--', this.W - 4);
    const h = Math.max(12, ls.length * 3.6 + 8);
    this.garantir(Math.min(h, 40));
    const y0 = this.y;
    this.fonte(8, 'bold'); d.text(rotulo, this.M + 2, this.y + 4);
    this.fonte(8);
    let yy = this.y + 8.2; let topo = y0;
    for (const l of ls) {
      if (yy > this.BASE - 2) { this.caixa(this.M, topo, this.W, yy - topo); this.nova(); topo = this.y; yy = this.y + 4; }
      d.text(l, this.M + 2, yy); yy += 3.6;
    }
    const fim = Math.max(yy - 1.5, topo + 12);
    this.caixa(this.M, topo, this.W, fim - topo);
    this.y = fim + 2;
  }

  /** Grade de fotos, 3 por linha, com moldura e "Imagem N: legenda". Retorna o próximo número. */
  alturaFotos(porLinha = 3) { return porLinha === 1 ? 95 : porLinha === 2 ? 62 : 44; }
  fotos(lista: { path: string; legenda: string }[], imagens: Record<string, ImagemRel>, inicio = 1, porLinha = 3): number {
    const d = this.doc;
    const cw = (this.W - 4 * (porLinha - 1)) / porLinha; const ch = porLinha === 1 ? 95 : porLinha === 2 ? 62 : 44;
    let n = inicio;
    for (let i = 0; i < lista.length; i += porLinha) {
      this.garantir(ch + 11);
      lista.slice(i, i + porLinha).forEach((f, j) => {
        const x = this.M + j * (cw + 4);
        this.caixa(x, this.y, cw, ch);
        const im = imagens[f.path];
        if (im) {
          this.imagem(im, x + 1, this.y + 1, cw - 2, ch - 2);
        } else { this.fonte(7, 'normal', SUAVE); d.text(this.tx.t('pdfc.fotoIndisponivel'), x + cw / 2, this.y + ch / 2, { align: 'center' }); }
        this.caixa(x, this.y + ch, cw, 7.6, CINZA);
        this.fonte(6.8); d.text(this.quebrar(`${this.tx.t('pdfc.imagem')} ${n}: ${f.legenda}`, cw - 2.4).slice(0, 2), x + 1.2, this.y + ch + 3);
        n += 1;
      });
      this.y += ch + 10.5;
    }
    return n;
  }

  /** Duas tabelas lado a lado (mão de obra indireta e direta), linha a linha, repetindo o cabeçalho na quebra. */
  duasColunas(titulos: [string, string], cab: string[], listas: [string[][], string[][]], totais: [string, string]) {
    const d = this.doc; const meia = (this.W - 4) / 2; const lg = [32, meia - 44, 12]; const xs = [this.M, this.M + meia + 4];
    const cabecalho = () => {
      xs.forEach((x, k) => { this.caixa(x, this.y, meia, 5, CINZA); this.fonte(7.5, 'bold'); d.text(titulos[k]!, x + meia / 2, this.y + 3.5, { align: 'center' }); });
      this.y += 5;
      xs.forEach((x) => { this.caixa(x, this.y, meia, 4.6); this.fonte(6.5, 'bold', SUAVE); let xx = x; cab.forEach((c, i) => { if (i) d.line(xx, this.y, xx, this.y + 4.6); d.text(c, xx + lg[i]! / 2, this.y + 3.2, { align: 'center' }); xx += lg[i]!; }); });
      this.y += 4.6;
    };
    this.garantir(20); cabecalho();
    const n = Math.max(listas[0].length, listas[1].length, 1);
    for (let i = 0; i < n; i++) {
      this.fonte(7.2);
      const cel = listas.map((l) => (l[i] ?? (i === 0 ? ['--', '--', '--'] : null))?.map((c, k) => this.quebrar(c, lg[k]! - 2)) ?? null);
      const h = Math.max(4.4, ...cel.flatMap((c) => (c ? c.map((x) => x.length * 3.1 + 1.3) : [0])));
      if (this.y + h > this.BASE) { this.nova(); cabecalho(); this.fonte(7.2); }
      cel.forEach((c, k) => { if (!c) return; let xx = xs[k]!; this.caixa(xx, this.y, meia, h);
        c.forEach((t, j) => { if (j) d.line(xx, this.y, xx, this.y + h); d.text(t, j === 2 ? xx + lg[j]! / 2 : xx + 1.2, this.y + 3.1, { align: j === 2 ? 'center' : 'left' }); xx += lg[j]!; }); });
      this.y += h;
    }
    this.garantir(5);
    xs.forEach((x, k) => { this.caixa(x, this.y, meia, 5, CINZA); this.fonte(7.5, 'bold'); d.text(totais[k]!, x + meia - 2, this.y + 3.5, { align: 'right' }); });
    this.y += 5;
  }

  assinaturas(lista: { nome: string; cargo: string }[]) {
    const d = this.doc;
    const linhas = Math.ceil(lista.length / 2);
    this.garantir(14 + linhas * 26);
    this.faixa(this.tx.t('pdfc.assinaturas'), 5, linhas * 26);
    this.caixa(this.M, this.y, this.W, linhas * 26);
    lista.forEach((a, i) => {
      const col = i % 2; const lin = Math.floor(i / 2);
      const x = this.M + 10 + col * (this.W / 2); const w = this.W / 2 - 20; const yy = this.y + 16 + lin * 26;
      d.setDrawColor(60, 60, 60); d.line(x, yy, x + w, yy);
      this.fonte(8, 'bold'); d.text(this.quebrar(a.nome, w)[0] ?? '', x + w / 2, yy + 4, { align: 'center' });
      this.fonte(7.5); d.text(this.quebrar(a.cargo, w)[0] ?? '', x + w / 2, yy + 7.5, { align: 'center' });
    });
    this.y += linhas * 26 + 4;
  }

  /** Cabeçalho de contrato e rodapé em todas as páginas (desenhado ao final). */
  cabecalhoERodape(c: CabecalhoDoc) {
    const d = this.doc; const tx = this.tx; const M = this.M, W = this.W, L = this.L, A = this.A;
    const total = d.getNumberOfPages();
    const marca = (x: number, yy: number, ligado: boolean, rotulo: string) => {
      d.setDrawColor(60, 60, 60); d.rect(x, yy - 2.6, 2.8, 2.8);
      if (ligado) { this.fonte(7, 'bold'); d.text('X', x + 0.55, yy - 0.3); }
      this.fonte(7); d.text(rotulo, x + 4, yy);
      return x + 4 + d.getTextWidth(rotulo) + 3;
    };
    const tres = (x: number, yy: number, v: ClimaRdo) => {
      let xx = marca(x, yy, v === 'bom', tx.t('pdfc.bom'));
      xx = marca(xx, yy, v === 'parcial', tx.t('pdfc.parcial'));
      marca(xx, yy, v === 'chuva', tx.t('pdfc.chuva'));
    };
    for (let p = 1; p <= total; p++) {
      d.setPage(p);
      const y0 = 8;
      const le = 44, ld = c.logoDireita ? 32 : 0, lt = W - le - ld - 36; const meio = M + le + lt / 2;
      this.caixa(M, y0, le, 16); this.caixa(M + le, y0, lt, 16); if (ld) this.caixa(M + le + lt, y0, ld, 16); this.caixa(M + W - 36, y0, 36, 16);
      if (c.logoEsquerda) this.imagem(c.logoEsquerda, M + 1.5, y0 + 1.5, le - 3, 13);
      else { this.fonte(9.5, 'bold', MARINHO); const n = this.quebrar(c.organizacao, le - 4).slice(0, 2); d.text(n, M + le / 2, y0 + (n.length > 1 ? 7 : 9), { align: 'center' }); }
      if (c.logoDireita) this.imagem(c.logoDireita, M + le + lt + 1.5, y0 + 1.5, ld - 3, 13);
      this.fonte(lt < 85 ? 9 : 10.5, 'bold'); const tit = this.quebrar(c.titulo, lt - 4).slice(0, 2); const sub = c.subtitulo ? (this.fonte(7.5, 'bold'), this.quebrar(c.subtitulo, lt - 4).slice(0, 2)) : [];
      const alto = tit.length * 4.2 + sub.length * 3.2; let yt = y0 + 8 - alto / 2 + 3.2;
      this.fonte(lt < 85 ? 9 : 10.5, 'bold'); for (const l of tit) { d.text(l, meio, yt, { align: 'center' }); yt += 4.2; }
      this.fonte(7.5, 'bold', SUAVE); for (const l of sub) { d.text(l, meio, yt, { align: 'center' }); yt += 3.2; }
      this.fonte(8, 'bold'); d.text(`${tx.t('pdfc.numero')}:`, M + W - 34.5, y0 + 4.5); d.text(`${tx.t('rel.data')}:`, M + W - 34.5, y0 + 9);
      this.fonte(8); d.text(c.numero, M + W - 2, y0 + 4.5, { align: 'right' }); d.text(c.data, M + W - 2, y0 + 9, { align: 'right' });
      d.text(c.diaSemana, M + W - 2, y0 + 13.5, { align: 'right' });
      const c1 = 105, c2 = 47, c3 = W - c1 - c2;
      c.linhas.forEach(([a, b, cc], i) => {
        const yy = y0 + 16 + i * 5;
        this.caixa(M, yy, c1, 5); this.caixa(M + c1, yy, c2, 5); this.caixa(M + c1 + c2, yy, c3, 5);
        this.fonte(7.5, 'bold'); d.text(a[0], M + 1.5, yy + 3.6);
        const xv = M + 3 + d.getTextWidth(a[0]);
        this.fonte(7.5); d.text(this.quebrar(a[1], c1 - (xv - M) - 2)[0] ?? '', xv, yy + 3.6);
        if (b) { this.fonte(7.5, 'bold'); d.text(b[0], M + c1 + 1.5, yy + 3.6); this.fonte(7.5); d.text(b[1], M + c1 + c2 - 1.5, yy + 3.6, { align: 'right' }); }
        this.fonte(7.5, 'bold'); d.text(cc[0], M + c1 + c2 + 1.5, yy + 3.6); this.fonte(7.5); d.text(this.quebrar(cc[1], c3 - d.getTextWidth(cc[0]) - 4)[0] ?? '', M + W - 1.5, yy + 3.6, { align: 'right' });
      });
      const yc = y0 + 16 + c.linhas.length * 5;
      this.caixa(M, yc, W, 13);
      this.fonte(7.5, 'bold'); d.text(`${tx.t('pdfc.condicoes')}:`, M + 1.5, yc + 3.5);
      d.text(`${tx.t('pdfc.manha')}:`, M + 22, yc + 6.5); d.text(`${tx.t('pdfc.tarde')}:`, M + 75, yc + 6.5);
      tres(M + 3, yc + 11, c.clima.manha); tres(M + 56, yc + 11, c.clima.tarde);
      this.fonte(7.5, 'bold'); d.text(`${tx.t('pdfc.pluviometria')}:`, M + 128, yc + 6.5, { align: 'center' });
      this.fonte(7.5); d.text(c.clima.pluviometria, M + 128, yc + 11, { align: 'center' });
      this.fonte(7.5, 'bold'); d.text(`${tx.t('pdfc.horario')}:`, M + 168, yc + 6.5, { align: 'center' });
      this.fonte(7.5); d.text(c.clima.horario, M + 168, yc + 11, { align: 'center' });
      // rodapé
      d.setDrawColor(150, 150, 150); d.line(M, A - 12.5, L - M, A - 12.5);
      this.fonte(6.5, 'normal', SUAVE);
      d.text(this.quebrar(c.rodapeEsq, 120).slice(0, 2), M, A - 9);
      const rod = [c.codigo ? `${tx.t('pdfc.codigo')}: ${c.codigo}` : '', c.revisao ? `${tx.t('pdfc.revisao')}: ${c.revisao}` : '', tx.t('rel.pagina', { x: p, y: total })].filter(Boolean);
      rod.forEach((r, i) => d.text(r, L - M, A - 9 + i * 2.8, { align: 'right' }));
    }
  }
}
