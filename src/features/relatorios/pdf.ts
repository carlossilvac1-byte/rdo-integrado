/**
 * PDF do RDO (A4 retrato) com jsPDF.
 * Regras: medir antes de desenhar com a mesma fonte; nenhum título órfão;
 * cabeçalho e rodapé com "Página x de y"; fotos numeradas a partir de 1.
 */
import { jsPDF } from 'jspdf';
import { configEfetiva } from './config';
import { resumoProducao, type ModeloRdo, type Textos } from './modelo';

export interface ImagemRel { dataUrl: string; w: number; h: number }

const MARINHO: [number, number, number] = [32, 54, 75];
const VERDE: [number, number, number] = [22, 163, 74];
const CINZA: [number, number, number] = [241, 245, 249];
const TEXTO: [number, number, number] = [30, 41, 59];
const SUAVE: [number, number, number] = [100, 116, 139];
const COR_STATUS: Record<string, [number, number, number]> = {
  aprovado: VERDE, pendente_validacao: [217, 119, 6], revisado: [37, 99, 235], em_preenchimento: [51, 78, 104], devolvido: [220, 38, 38], nao_iniciado: SUAVE,
};

export function gerarPdf(m: ModeloRdo, imagens: Record<string, ImagemRel>, tx: Textos, comprimir = true): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: comprimir });
  const L = 210, A = 297, M = 14, W = L - 2 * M, TOPO = 30, BASE = A - 16;
  let y = TOPO;
  const cfg = m.config ?? configEfetiva(null);
  const sec = cfg.secoes;

  const fonte = (tam: number, estilo: 'normal' | 'bold' = 'normal', cor = TEXTO) => {
    doc.setFont('helvetica', estilo); doc.setFontSize(tam); doc.setTextColor(...cor);
  };
  const quebrar = (texto: string, largura: number) => doc.splitTextToSize(texto, largura) as string[];
  const novaPagina = () => { doc.addPage(); y = TOPO; };
  const garantir = (h: number) => { if (y + h > BASE) novaPagina(); };

  // ---------------- capa / identificação
  const ind = m.individual;
  const blocoIdentificacao = () => {
    const pares: [string, string][] = ind ? [
      [tx.t('rel.obra'), `${m.obraCodigo} - ${m.obraNome}`],
      [tx.t('rel.data'), m.data],
      [tx.t('ind.area'), ind.area],
      [tx.t('ind.fiscal'), ind.escopo === 'meus' ? ind.fiscal : tx.t('ind.todosFiscais')],
      [tx.t('rel.status'), m.areas[0]?.statusTexto ?? '-'],
      ['RDO', m.numero || tx.t('ind.rdoNaoAberto')],
    ] : [
      [tx.t('rel.obra'), `${m.obraCodigo} - ${m.obraNome}`],
      [tx.t('rel.data'), m.data],
      [tx.t('rel.status'), `${m.statusTexto}${m.parcial ? ` (${tx.t('rdo.parcial')})` : ''}`],
      [tx.t('rel.versao'), m.versao > 0 ? `v${m.versao}` : '-'],
    ];
    fonte(10, 'normal');
    const valores = pares.map(([, v]) => quebrar(v, W / 2 - 8).slice(0, 2));
    const linhas: number[] = [];
    for (let i = 0; i < pares.length; i += 2) linhas.push(6 + Math.max(valores[i]!.length, valores[i + 1]?.length ?? 1) * 4.3);
    const altura = 5 + linhas.reduce((a, b) => a + b, 0);
    doc.setFillColor(...CINZA); doc.roundedRect(M, y, W, altura, 2, 2, 'F');
    pares.forEach(([r], i) => {
      const linha = Math.floor(i / 2);
      const x = M + 4 + (i % 2) * (W / 2), yy = y + 7 + linhas.slice(0, linha).reduce((a, b) => a + b, 0);
      fonte(7.5, 'bold', SUAVE); doc.text(r.toUpperCase(), x, yy);
      fonte(10, 'normal'); doc.text(valores[i]!, x, yy + 4.5);
    });
    y += altura + 6;
    if (cfg.subtitulo) {
      fonte(10, 'bold', MARINHO);
      const ls = quebrar(cfg.subtitulo, W);
      doc.text(ls, M, y); y += ls.length * 4.6 + 3;
    }
    if (m.justificativa) {
      fonte(9, 'normal');
      const ls = quebrar(`${tx.t('rdo.justificativa')}: ${m.justificativa}`, W);
      garantir(ls.length * 4.2 + 3);
      doc.text(ls, M, y); y += ls.length * 4.2 + 4;
    }
  };

  // ---------------- quadro-resumo das áreas
  const quadroAreas = () => {
    garantir(12 + m.areas.length * 7);
    fonte(11, 'bold', MARINHO); doc.text(tx.t('rel.situacaoAreas'), M, y); y += 5;
    for (const a of m.areas) {
      doc.setDrawColor(226, 232, 240); doc.line(M, y + 5, M + W, y + 5);
      fonte(9.5); doc.text(a.nome, M + 1, y + 3.5);
      const cor = a.semAtividade ? SUAVE : COR_STATUS[a.status] ?? SUAVE;
      const rot = a.semAtividade ? tx.t('rel.semAtividade') : a.semOcorrencia ? `${a.statusTexto} - ${tx.t('area.semOcorrencia')}` : a.statusTexto;
      fonte(8.5, 'bold', cor); doc.text(rot, M + W - 1, y + 3.5, { align: 'right' });
      y += 7;
    }
    y += 5;
  };

  // ---------------- áreas e registros
  let nFoto = 0;
  const secaoArea = (a: ModeloRdo['areas'][number]) => {
    // Área sem atividade no dia: só aparece no quadro-resumo
    if (a.semAtividade && !ind) return;
    // Título nunca fica sozinho no pé da página: reserva título + primeira linha
    garantir(10 + 14);
    doc.setFillColor(...MARINHO); doc.rect(M, y, W, 8, 'F');
    fonte(10.5, 'bold', [255, 255, 255]); doc.text(a.nome, M + 3, y + 5.5);
    fonte(8.5, 'bold', [255, 255, 255]); doc.text(a.statusTexto, M + W - 3, y + 5.5, { align: 'right' });
    y += 12;
    if (a.motivoDevolucao && a.status === 'devolvido') {
      fonte(9, 'normal', [220, 38, 38]); const ls = quebrar(`${tx.t('area.devolvidaPor')}: ${a.motivoDevolucao}`, W);
      garantir(ls.length * 4.2); doc.text(ls, M, y); y += ls.length * 4.2 + 2;
    }
    if (a.semOcorrencia) {
      fonte(9.5, 'normal'); const ls = quebrar(`${tx.t('area.semOcorrenciaDeclarada')}${a.observacao ? `: ${a.observacao}` : ''}`, W);
      garantir(ls.length * 4.4); doc.text(ls, M, y); y += ls.length * 4.4 + 4; return;
    }
    if (!a.registros.length) {
      fonte(9.5, 'normal', SUAVE); doc.text(tx.t('rel.semRegistrosArea'), M, y); y += 8; return;
    }
    a.registros.forEach((r, i) => {
      garantir(8 + 6);
      fonte(9.5, 'bold', MARINHO);
      doc.text(`${i + 1}. ${r.formulario}`, M, y);
      fonte(7.5, 'normal', SUAVE);
      doc.text(`${tx.t('rel.responsavel')}: ${r.autor} - ${tx.t('rel.versaoForm', { n: r.versao })}`, M + W, y, { align: 'right' });
      y += 5;
      const colR = 52;
      for (const l of r.linhas) {
        fonte(8.5, 'normal');
        const vs = quebrar(l.valor, W - colR - 2);
        const rs = (fonte(8, 'bold', SUAVE), quebrar(l.rotulo, colR - 3));
        const h = Math.max(vs.length, rs.length) * 3.9 + 1.6;
        garantir(h);
        fonte(8, 'bold', SUAVE); doc.text(rs, M + 1, y);
        fonte(8.5, 'normal'); doc.text(vs, M + colR, y);
        y += h;
      }
      // Fotos: N por linha (modelo), numeradas
      if (!sec.fotos) { y += 3; return; }
      const porLinha = cfg.fotos_por_linha;
      const fotos = r.fotos.filter((f) => imagens[f.path]);
      const larg = (W - 6 * (porLinha - 1)) / porLinha;
      const hMaxFoto = porLinha === 1 ? 110 : porLinha === 2 ? 70 : 50;
      for (let k = 0; k < fotos.length; k += porLinha) {
        const par = fotos.slice(k, k + porLinha);
        const alturas = par.map((f) => { const im = imagens[f.path]!; return Math.min(larg * (im.h / im.w), hMaxFoto); });
        const hMax = Math.max(...alturas);
        const hLinha = hMax + 7;
        garantir(hLinha + 2);
        par.forEach((f, j) => {
          const im = imagens[f.path]!;
          const h = alturas[j]!; const w = Math.min(larg, h * (im.w / im.h));
          const x = M + j * (larg + 6) + (larg - w) / 2;
          doc.addImage(im.dataUrl, 'JPEG', x, y + (hMax - h), w, h, undefined, 'FAST');
          nFoto += 1;
          fonte(7.5, 'normal', SUAVE);
          doc.text(quebrar(`${tx.t('rel.foto')} ${nFoto} - ${f.legenda}`, larg)[0] ?? '', M + j * (larg + 6), y + hMax + 4);
        });
        y += hLinha;
      }
      const semImagem = r.fotos.length - fotos.length;
      if (semImagem > 0) { fonte(8, 'normal', SUAVE); y += 2; garantir(5); doc.text(tx.t('rel.fotosIndisponiveis', { count: semImagem }), M, y); y += 5; }
      y += 3;
    });
    y += 2;
  };

  // ---------------- tabela simples (cabeçalho repetido a cada página)
  const tabela = (titulo: string, cab: string[], larguras: number[], linhas: string[][]) => {
    if (!linhas.length) return;
    garantir(22);
    fonte(11, 'bold', MARINHO); doc.text(titulo, M, y); y += 4;
    const xs = larguras.reduce<number[]>((acc, _l, i) => [...acc, i === 0 ? M : acc[i - 1]! + larguras[i - 1]!], []);
    const cabecalho = () => {
      doc.setFillColor(...CINZA); doc.rect(M, y, W, 6, 'F');
      fonte(7.5, 'bold', SUAVE); cab.forEach((c, i) => doc.text(c.toUpperCase(), xs[i]! + 1.5, y + 4));
      y += 8;
    };
    cabecalho();
    for (const l of linhas) {
      fonte(8.5, 'normal');
      const celulas = l.map((c, i) => quebrar(c, larguras[i]! - 3));
      const alt = Math.max(...celulas.map((c) => c.length)) * 3.9 + 2;
      if (y + alt > BASE) { novaPagina(); cabecalho(); fonte(8.5, 'normal'); }
      celulas.forEach((c, i) => doc.text(c, xs[i]! + 1.5, y));
      doc.setDrawColor(241, 245, 249); doc.line(M, y + alt - 2.6, M + W, y + alt - 2.6);
      y += alt;
    }
    y += 5;
  };

  const producao = () => {
    if (!sec.producao || !m.producao?.length) return;
    const grupos = resumoProducao(m.producao);
    tabela(tx.t('prod.doDia'), [tx.t('prod.atividade'), tx.t('prod.torres'), tx.t('prod.quantidade')], [70, W - 110, 40],
      grupos.map((g) => [g.atividade, g.torres.join(', ') || '-', `${g.total.toLocaleString(m.idioma ?? 'pt-BR', { maximumFractionDigits: 3 })} ${g.unidade}`]));
  };

  const ocorrencias = () => {
    if (!sec.ocorrencias || !m.ocorrencias?.length) return;
    tabela(tx.t('menu.ocorrencias'), [tx.t('oc.campo.titulo'), tx.t('oc.campo.area'), tx.t('oc.campo.gravidade'), tx.t('rel.status'), tx.t('oc.campo.prazo')],
      [W - 132, 40, 26, 34, 32],
      m.ocorrencias.map((o) => [`${o.tipo}: ${o.titulo}${o.responsavel ? ` (${o.responsavel})` : ''}`, o.area, o.gravidade, o.status, o.prazo ?? '-']));
  };

  const condicoes = () => {
    const lista = m.condicoes ?? [];
    if (!lista.length) return;
    const porFiscal = !ind || ind.escopo === 'area';
    tabela(tx.t('cond.titulo'),
      [...(ind ? [] : [tx.t('ind.area')]), ...(porFiscal ? [tx.t('ind.fiscal')] : []), tx.t('cond.manha'), tx.t('cond.tarde'), tx.t('cond.condicao'), tx.t('cond.efetivo')],
      [...(ind ? [] : [30]), ...(porFiscal ? [36] : []), 26, 26, W - 76 - (porFiscal ? 36 : 0) - (ind ? 0 : 30), 24],
      lista.map((c) => [...(ind ? [] : [c.area]), ...(porFiscal ? [c.fiscal] : []), c.manha || '-', c.tarde || '-',
        [c.condicao, c.observacao].filter(Boolean).join(' - ') || '-', c.efetivo || '-']));
  };

  const assinaturas = () => {
    // Relatório individual: o fiscal assina sempre; o modelo pode acrescentar (ex.: Contratada)
    const nomes = ind ? [`${ind.escopo === 'meus' ? ind.fiscal : tx.t('ind.fiscal')} - ${tx.t('ind.fiscal')}`, ...cfg.assinaturas].slice(0, 4)
      : sec.assinaturas ? cfg.assinaturas : [];
    if (!nomes.length) return;
    garantir(40);
    fonte(11, 'bold', MARINHO); doc.text(tx.t('modelo.assinaturas'), M, y); y += 22;
    const n = nomes.length; const larg = (W - 10 * (n - 1)) / n;
    nomes.forEach((nome, i) => {
      const x = M + i * (larg + 10);
      doc.setDrawColor(100, 116, 139); doc.line(x, y, x + larg, y);
      fonte(8.5, 'normal', SUAVE); doc.text(quebrar(nome, larg), x + larg / 2, y + 4.5, { align: 'center' });
    });
    y += 14;
  };

  // ---------------- histórico
  const historico = () => {
    if (!sec.historico) return;
    if (!m.historico.length) return;
    garantir(20);
    fonte(11, 'bold', MARINHO); doc.text(tx.t('rel.historico'), M, y); y += 5;
    const cols = [0, 26, 60, 116];
    const larguras = [25, 33, 55, W - 116];
    for (const h of m.historico) {
      fonte(8, 'normal');
      const celulas = [
        [h.em], quebrar(h.alvo, larguras[1]!), quebrar(`${h.de ? `${h.de} > ` : ''}${h.para}`, larguras[2]!),
        quebrar(h.justificativa ? `${h.ator}: ${h.justificativa}` : h.ator, larguras[3]!),
      ];
      const alt = Math.max(...celulas.map((c) => c.length)) * 3.8 + 2;
      garantir(alt);
      celulas.forEach((c, i) => doc.text(c, M + cols[i]!, y));
      doc.setDrawColor(241, 245, 249); doc.line(M, y + alt - 2.6, M + W, y + alt - 2.6);
      y += alt;
    }
  };

  blocoIdentificacao();
  if (sec.quadro_areas && !ind) quadroAreas();
  condicoes();
  if (sec.registros) m.areas.forEach(secaoArea);
  producao();
  ocorrencias();
  if (!ind) historico();
  if (ind && ind.naFila > 0) {
    fonte(8.5, 'normal', [180, 83, 9]); const ls = quebrar(tx.t('ind.naFila', { count: ind.naFila }), W);
    garantir(ls.length * 4.2 + 4); doc.text(ls, M, y); y += ls.length * 4.2 + 4;
  }
  assinaturas();

  // ---------------- cabeçalho e rodapé em todas as páginas
  const total = doc.getNumberOfPages();
  for (let p = 1; p <= total; p++) {
    doc.setPage(p);
    doc.setFillColor(...MARINHO); doc.rect(0, 0, L, 20, 'F');
    doc.setFillColor(...VERDE); doc.rect(0, 20, L, 1.2, 'F');
    fonte(12, 'bold', [255, 255, 255]); doc.text(m.organizacao, M, 9);
    const titulo = ind ? tx.t(ind.escopo === 'meus' ? 'ind.tituloMeu' : 'ind.tituloArea') : cfg.titulo ?? tx.t('rel.tituloDoc');
    fonte(8.5, 'normal', [255, 255, 255]); doc.text(quebrar(titulo, 120)[0] ?? '', M, 14.5);
    fonte(12, 'bold', [255, 255, 255]); doc.text(ind ? quebrar(ind.area, 60)[0] ?? '' : `RDO ${m.numero}`, L - M, 9, { align: 'right' });
    fonte(8.5, 'normal', [255, 255, 255]); doc.text(m.data, L - M, 14.5, { align: 'right' });
    doc.setDrawColor(226, 232, 240); doc.line(M, A - 11, L - M, A - 11);
    fonte(7.5, 'normal', SUAVE);
    doc.text(`RDO Integrado - ${tx.t('rel.emitidoEm')} ${m.emitidoEm}`, M, A - 7);
    if (cfg.rodape) { fonte(7, 'normal', SUAVE); doc.text(quebrar(cfg.rodape, W - 30)[0] ?? '', M, A - 3.5); fonte(7.5, 'normal', SUAVE); }
    doc.text(tx.t('rel.pagina', { x: p, y: total }), L - M, A - 7, { align: 'right' });
  }
  return doc;
}
