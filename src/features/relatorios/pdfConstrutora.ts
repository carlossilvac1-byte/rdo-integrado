/**
 * PDF do RDO Geral no layout do RDO da construtora (A4 retrato).
 * Cabeçalho completo repetido em todas as páginas; tabelas repetem o cabeçalho
 * ao quebrar página; nenhum título fica sozinho no pé da página.
 */
import { jsPDF } from 'jspdf';
import type { ImagemRel } from './pdf';
import type { ClimaRdo, ModeloConstrutora } from './construtora';
import type { Textos } from './modelo';

const PRETO: [number, number, number] = [20, 20, 20];
const CINZA: [number, number, number] = [235, 237, 240];
const CINZA2: [number, number, number] = [210, 214, 220];
const SUAVE: [number, number, number] = [90, 96, 110];

export function gerarPdfConstrutora(m: ModeloConstrutora, imagens: Record<string, ImagemRel>, tx: Textos, comprimir = true): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: comprimir });
  const L = 210, A = 297, M = 10, W = L - 2 * M, CAB = 54, BASE = A - 14;
  let y = CAB;
  const fonte = (tam: number, estilo: 'normal' | 'bold' = 'normal', cor = PRETO) => { doc.setFont('helvetica', estilo); doc.setFontSize(tam); doc.setTextColor(...cor); };
  const quebrar = (t: string, w: number) => doc.splitTextToSize(t || '', w) as string[];
  const nova = () => { doc.addPage(); y = CAB; };
  const garantir = (h: number) => { if (y + h > BASE) nova(); };
  const caixa = (x: number, yy: number, w: number, h: number, fill?: [number, number, number]) => {
    doc.setDrawColor(60, 60, 60); doc.setLineWidth(0.2);
    if (fill) { doc.setFillColor(...fill); doc.rect(x, yy, w, h, 'FD'); } else doc.rect(x, yy, w, h);
  };
  const faixa = (texto: string, h = 6) => {
    garantir(h + 8);
    caixa(M, y, W, h, CINZA2);
    fonte(9, 'bold'); doc.text(texto.toUpperCase(), L / 2, y + h / 2 + 1.2, { align: 'center' });
    y += h;
  };

  // ---------------- tabela genérica
  const tabela = (cab: string[], larg: number[], linhas: { celulas: string[]; grupo?: boolean }[], alinhar: ('l' | 'c' | 'r')[], x0 = M) => {
    const xs = larg.reduce<number[]>((a, _w, i) => [...a, i === 0 ? x0 : a[i - 1]! + larg[i - 1]!], []);
    const total = larg.reduce((a, b) => a + b, 0);
    const cabecalho = () => {
      caixa(x0, y, total, 5.5, CINZA);
      fonte(7.5, 'bold');
      cab.forEach((c, i) => doc.text(c, alinhar[i] === 'l' ? xs[i]! + 1.5 : xs[i]! + larg[i]! / 2, y + 3.8, { align: alinhar[i] === 'l' ? 'left' : 'center' }));
      y += 5.5;
    };
    garantir(12); cabecalho();
    for (const l of linhas) {
      fonte(7.5, l.grupo ? 'bold' : 'normal');
      const cel = l.celulas.map((c, i) => quebrar(c, larg[i]! - 3));
      const h = Math.max(4.6, ...cel.map((c) => c.length * 3.3 + 1.4));
      if (y + h > BASE) { nova(); cabecalho(); fonte(7.5, l.grupo ? 'bold' : 'normal'); }
      if (l.grupo) caixa(x0, y, total, h, CINZA); else caixa(x0, y, total, h);
      cel.forEach((c, i) => {
        if (i > 0 && !l.grupo) doc.line(xs[i]!, y, xs[i]!, y + h);
        const tx0 = alinhar[i] === 'l' ? xs[i]! + 1.5 : alinhar[i] === 'r' ? xs[i]! + larg[i]! - 1.5 : xs[i]! + larg[i]! / 2;
        doc.text(c, tx0, y + 3.3, { align: alinhar[i] === 'l' ? 'left' : alinhar[i] === 'r' ? 'right' : 'center' });
      });
      y += h;
    }
  };

  // ---------------- EFETIVO
  const efetivo = () => {
    const ind = m.efetivo.filter((x) => x.categoria === 'indireta');
    const dir = m.efetivo.filter((x) => x.categoria === 'direta');
    const eqp = m.efetivo.filter((x) => x.categoria === 'equipamento');
    faixa(tx.t('pdfc.efetivo'));
    y += 3;
    const meia = (W - 6) / 2; const lg = [20, meia - 34, 14];
    const soma = (l: typeof ind) => l.reduce((s, x) => s + x.quantidade, 0);
    garantir(16);
    fonte(8.5, 'bold'); doc.text(tx.t('pdfc.maoIndireta'), M, y + 3); doc.text(tx.t('pdfc.maoDireta'), M + meia + 6, y + 3);
    y += 5;
    const cabecalhoPar = () => {
      for (const x0 of [M, M + meia + 6]) {
        caixa(x0, y, meia, 5, CINZA); fonte(7, 'bold');
        doc.text(tx.t('pdfc.empresa'), x0 + lg[0]! / 2, y + 3.5, { align: 'center' });
        doc.text(tx.t('pdfc.funcao'), x0 + lg[0]! + lg[1]! / 2, y + 3.5, { align: 'center' });
        doc.text(tx.t('pdfc.qtd'), x0 + lg[0]! + lg[1]! + lg[2]! / 2, y + 3.5, { align: 'center' });
      }
      y += 5;
    };
    cabecalhoPar();
    const n = Math.max(ind.length, dir.length, 1);
    for (let i = 0; i < n; i++) {
      if (y + 4.4 > BASE) { nova(); cabecalhoPar(); }
      [[ind[i], M], [dir[i], M + meia + 6]].forEach(([l, x0]) => {
        const lin = l as (typeof ind)[number] | undefined; const xx = x0 as number;
        if (!lin) return;
        caixa(xx, y, meia, 4.4); doc.line(xx + lg[0]!, y, xx + lg[0]!, y + 4.4); doc.line(xx + lg[0]! + lg[1]!, y, xx + lg[0]! + lg[1]!, y + 4.4);
        fonte(7);
        doc.text(quebrar(lin.empresa, lg[0]! - 2)[0] ?? '', xx + lg[0]! / 2, y + 3.1, { align: 'center' });
        doc.text(quebrar(lin.descricao, lg[1]! - 2)[0] ?? '', xx + lg[0]! + 1.2, y + 3.1);
        doc.text(String(lin.quantidade), xx + lg[0]! + lg[1]! + lg[2]! / 2, y + 3.1, { align: 'center' });
      });
      if (!ind.length && i === 0) { fonte(7, 'normal', SUAVE); doc.text('--', M + meia / 2, y + 3.1, { align: 'center' }); }
      if (!dir.length && i === 0) { fonte(7, 'normal', SUAVE); doc.text('--', M + meia + 6 + meia / 2, y + 3.1, { align: 'center' }); }
      y += 4.4;
    }
    garantir(12);
    fonte(8, 'bold');
    doc.text(`${tx.t('pdfc.total')}: ${soma(ind)}`, M + meia - 2, y + 4, { align: 'right' });
    doc.text(`${tx.t('pdfc.total')}: ${soma(dir)}`, M + W - 2, y + 4, { align: 'right' });
    doc.text(`${tx.t('pdfc.totalIndDir')}: ${soma(ind) + soma(dir)}`, M + W - 2, y + 8.5, { align: 'right' });
    y += 13;
    garantir(18);
    fonte(8.5, 'bold'); doc.text(tx.t('pdfc.equipamentos'), M, y + 3); y += 5;
    tabela([tx.t('pdfc.empresa'), tx.t('pdfc.descricao'), tx.t('pdfc.qtd')], [24, 100, 16],
      eqp.length ? eqp.map((e) => ({ celulas: [e.empresa, e.descricao, String(e.quantidade)] })) : [{ celulas: ['--', '--', '--'] }], ['c', 'l', 'c']);
    fonte(8, 'bold'); garantir(7); doc.text(`${tx.t('pdfc.total')}: ${soma(eqp)}`, M + 140 - 2, y + 4.5, { align: 'right' });
    y += 9;
  };

  // ---------------- ATIVIDADES EXECUTADAS
  const atividades = () => {
    garantir(30);
    faixa(m.linha);
    faixa(tx.t('pdfc.atividades'), 5);
    const linhas: { celulas: string[]; grupo?: boolean }[] = [];
    let grupoAtual = '';
    for (const a of m.atividades) {
      if (a.grupo !== grupoAtual) {
        grupoAtual = a.grupo;
        const num = a.codigo.includes('.') ? a.codigo.split('.')[0]! : '';
        linhas.push({ grupo: true, celulas: [num, a.grupo || tx.t('pdfc.semGrupo'), '', '', ''] });
      }
      linhas.push({ celulas: [a.codigo, a.nome, a.unidade, a.quantidade, a.descricao || '--'] });
    }
    tabela([tx.t('pdfc.item'), tx.t('pdfc.atividade'), tx.t('pdfc.und'), tx.t('pdfc.qtdAbrev'), tx.t('pdfc.descricao')], [16, 64, 14, 16, W - 110],
      linhas.length ? linhas : [{ celulas: ['--', tx.t('pdfc.semAtividades'), '--', '--', '--'] }], ['c', 'l', 'c', 'c', 'l']);
    y += 4;
  };

  const impedimentos = () => {
    garantir(40);
    faixa(tx.t('pdfc.impedimentos'), 5);
    tabela([tx.t('pdfc.impedimento'), tx.t('pdfc.torres'), '%'], [100, 30, 30], [
      ...m.impedimentos.map((i) => ({ celulas: [i.rotulo, String(i.torres), i.pct] })),
      { grupo: true, celulas: [tx.t('pdfc.totalImpedidas'), String(m.totalImpedidas), pct(m.totalImpedidas, m.totalTorres)] },
      { grupo: true, celulas: [tx.t('pdfc.totalLiberadas'), String(m.totalLiberadas), pct(m.totalLiberadas, m.totalTorres)] },
    ], ['l', 'c', 'c']);
    y += 4;
  };

  const blocoTexto = (rotulo: string, texto: string) => {
    fonte(8);
    const ls = quebrar(texto || '--', W - 4);
    const h = Math.max(12, ls.length * 3.6 + 8);
    garantir(Math.min(h, 40));
    caixa(M, y, W, Math.min(h, BASE - y));
    fonte(8, 'bold'); doc.text(rotulo, M + 2, y + 4);
    fonte(8);
    let yy = y + 8;
    for (const l of ls) {
      if (yy > BASE - 2) { nova(); caixa(M, y, W, 10); yy = y + 5; }
      doc.text(l, M + 2, yy); yy += 3.6;
    }
    y = Math.max(yy, y + 12) + 2;
  };

  const comentarios = () => {
    garantir(30);
    faixa(tx.t('pdfc.comentarios'), 5);
    blocoTexto(`${tx.t('coment.contratada')}:`, m.comentarioContratada);
    blocoTexto(`${tx.t('coment.contratante')}:`, m.comentarioContratante);
    y += 2;
  };

  const fiscalizacao = () => {
    if (!m.fiscalizacao.length && !m.ocorrencias.length) return;
    garantir(24);
    faixa(tx.t('pdfc.fiscalizacao'), 5);
    if (m.fiscalizacao.length) blocoTexto(`${tx.t('pdfc.registrosAreas')}:`, m.fiscalizacao.map((x) => `- ${x}`).join('\n'));
    if (m.ocorrencias.length) {
      tabela([tx.t('oc.campo.titulo'), tx.t('oc.campo.area'), tx.t('oc.campo.gravidade'), tx.t('rel.status'), tx.t('oc.campo.prazo')], [W - 120, 36, 24, 34, 26],
        m.ocorrencias.map((o) => ({ celulas: [o.titulo, o.area, o.gravidade, o.status, o.prazo] })), ['l', 'c', 'c', 'c', 'c']);
    }
    y += 4;
  };

  const assinaturas = () => {
    const lista = m.assinaturas.length ? m.assinaturas : [{ nome: '', cargo: tx.t('pdfc.contratada') }, { nome: '', cargo: tx.t('pdfc.contratante') }];
    const linhasAss = Math.ceil(lista.length / 2);
    garantir(14 + linhasAss * 26);
    faixa(tx.t('pdfc.assinaturas'), 5);
    caixa(M, y, W, linhasAss * 26);
    lista.forEach((a, i) => {
      const col = i % 2; const lin = Math.floor(i / 2);
      const x = M + 10 + col * (W / 2); const w = W / 2 - 20; const yy = y + 16 + lin * 26;
      doc.setDrawColor(60, 60, 60); doc.line(x, yy, x + w, yy);
      fonte(8, 'bold'); doc.text(quebrar(a.nome, w)[0] ?? '', x + w / 2, yy + 4, { align: 'center' });
      fonte(7.5); doc.text(quebrar(a.cargo, w)[0] ?? '', x + w / 2, yy + 7.5, { align: 'center' });
    });
    y += linhasAss * 26 + 4;
  };

  const fotos = () => {
    if (!m.fotos.length) return;
    const cw = (W - 8) / 3, ch = 46;
    garantir(14 + ch + 8);
    faixa(tx.t('pdfc.fotos'), 5);
    y += 3;
    for (let i = 0; i < m.fotos.length; i += 3) {
      garantir(ch + 9);
      m.fotos.slice(i, i + 3).forEach((f, j) => {
        const x = M + j * (cw + 4);
        caixa(x, y, cw, ch);
        const im = imagens[f.path];
        if (im) {
          const k = Math.min((cw - 2) / im.w, (ch - 2) / im.h);
          const w = im.w * k, h = im.h * k;
          doc.addImage(im.dataUrl, 'JPEG', x + (cw - w) / 2, y + (ch - h) / 2, w, h, undefined, 'FAST');
        } else { fonte(7, 'normal', SUAVE); doc.text(tx.t('pdfc.fotoIndisponivel'), x + cw / 2, y + ch / 2, { align: 'center' }); }
        fonte(7, 'normal');
        doc.text(quebrar(`${tx.t('pdfc.imagem')} ${i + j + 1}: ${f.legenda}`, cw)[0] ?? '', x, y + ch + 3.5);
      });
      y += ch + 7;
    }
  };

  efetivo();
  atividades();
  impedimentos();
  comentarios();
  fiscalizacao();
  assinaturas();
  fotos();

  // ---------------- cabeçalho do contrato e rodapé em todas as páginas
  const total = doc.getNumberOfPages();
  const marca = (x: number, yy: number, ligado: boolean, rotulo: string) => {
    doc.setDrawColor(60, 60, 60); doc.rect(x, yy - 2.6, 2.8, 2.8);
    if (ligado) { fonte(7, 'bold'); doc.text('X', x + 0.55, yy - 0.3); }
    fonte(7); doc.text(rotulo, x + 4, yy);
    return x + 4 + doc.getTextWidth(rotulo) + 3;
  };
  const tresCaixas = (x: number, yy: number, v: ClimaRdo) => {
    let xx = marca(x, yy, v === 'bom', tx.t('pdfc.bom'));
    xx = marca(xx, yy, v === 'parcial', tx.t('pdfc.parcial'));
    marca(xx, yy, v === 'chuva', tx.t('pdfc.chuva'));
  };
  for (let p = 1; p <= total; p++) {
    doc.setPage(p);
    const y0 = 8;
    // linha 1: organização | título | nº e data
    caixa(M, y0, 48, 16); caixa(M + 48, y0, W - 88, 16); caixa(M + W - 40, y0, 40, 16);
    fonte(10, 'bold'); doc.text(quebrar(m.organizacao, 44).slice(0, 2), M + 24, y0 + 7, { align: 'center' });
    fonte(10.5, 'bold'); doc.text(tx.t('pdfc.titulo'), M + 48 + (W - 88) / 2, y0 + 9, { align: 'center' });
    fonte(8, 'bold'); doc.text(`${tx.t('pdfc.numero')}:`, M + W - 38, y0 + 4.5); doc.text(`${tx.t('rel.data')}:`, M + W - 38, y0 + 9);
    fonte(8); doc.text(m.numero, M + W - 2, y0 + 4.5, { align: 'right' }); doc.text(m.data, M + W - 2, y0 + 9, { align: 'right' });
    doc.text(m.diaSemana, M + W - 2, y0 + 13.5, { align: 'right' });
    // linhas 2-4: contrato
    const c1 = 105, c2 = 47, c3 = W - c1 - c2;
    const lin = (yy: number, a: [string, string], b: [string, string] | null, c: [string, string]) => {
      caixa(M, yy, c1, 5); caixa(M + c1, yy, c2, 5); caixa(M + c1 + c2, yy, c3, 5);
      fonte(7.5, 'bold'); doc.text(a[0], M + 1.5, yy + 3.6);
      const xv = M + 3 + doc.getTextWidth(a[0]);
      fonte(7.5); doc.text(quebrar(a[1], c1 - (xv - M) - 2)[0] ?? '', xv, yy + 3.6);
      if (b) { fonte(7.5, 'bold'); doc.text(b[0], M + c1 + 1.5, yy + 3.6); fonte(7.5); doc.text(b[1], M + c1 + c2 - 1.5, yy + 3.6, { align: 'right' }); }
      fonte(7.5, 'bold'); doc.text(c[0], M + c1 + c2 + 1.5, yy + 3.6); fonte(7.5); doc.text(c[1], M + W - 1.5, yy + 3.6, { align: 'right' });
    };
    lin(y0 + 16, [`${tx.t('pdfc.contrato')}:`, m.contrato], [`${tx.t('pdfc.dataOs')}:`, m.dataOs], [`${tx.t('pdfc.inicio')}:`, m.inicio]);
    lin(y0 + 21, [`${tx.t('pdfc.projeto')}:`, m.projeto], null, [`${tx.t('pdfc.termino')}:`, m.termino]);
    lin(y0 + 26, [`${tx.t('pdfc.cliente')}:`, m.cliente], null, [`${tx.t('pdfc.duracao')}:`, m.duracaoRestante]);
    // condições climáticas
    caixa(M, y0 + 31, W, 13);
    fonte(7.5, 'bold'); doc.text(`${tx.t('pdfc.condicoes')}:`, M + 1.5, y0 + 34.5);
    fonte(7.5, 'bold'); doc.text(`${tx.t('pdfc.manha')}:`, M + 22, y0 + 37.5); doc.text(`${tx.t('pdfc.tarde')}:`, M + 75, y0 + 37.5);
    tresCaixas(M + 3, y0 + 42, m.clima.manha); tresCaixas(M + 56, y0 + 42, m.clima.tarde);
    fonte(7.5, 'bold'); doc.text(`${tx.t('pdfc.pluviometria')}:`, M + 128, y0 + 37.5, { align: 'center' });
    fonte(7.5); doc.text(m.clima.pluviometria, M + 128, y0 + 42, { align: 'center' });
    fonte(7.5, 'bold'); doc.text(`${tx.t('pdfc.horario')}:`, M + 168, y0 + 37.5, { align: 'center' });
    fonte(7.5); doc.text(m.clima.horario, M + 168, y0 + 42, { align: 'center' });
    // rodapé
    fonte(6.5, 'normal', SUAVE);
    doc.text(`RDO Integrado - ${m.status}`, M, A - 6);
    const rod = [m.codigo ? `${tx.t('pdfc.codigo')}: ${m.codigo}` : '', m.revisao ? `${tx.t('pdfc.revisao')}: ${m.revisao}` : '', tx.t('rel.pagina', { x: p, y: total })].filter(Boolean);
    rod.forEach((r, i) => doc.text(r, L - M, A - 10 + i * 3, { align: 'right' }));
  }
  return doc;
}

function pct(n: number, total: number) {
  return total ? `${((n / total) * 100).toFixed(1).replace('.', ',')}%` : '0,0%';
}
