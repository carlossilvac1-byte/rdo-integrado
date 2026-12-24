/**
 * PDF do RDO (A4 retrato): RDO Geral (layout padrão) e relatório individual do fiscal.
 * Visual de documento de obra: cabeçalho de contrato e clima em todas as páginas,
 * grade com bordas, faixas de seção, fotos numeradas em moldura e quadro de assinaturas.
 * Regras: medir antes de desenhar; nenhum título órfão; tabelas repetem o cabeçalho.
 */
import type { jsPDF } from 'jspdf';
import { configEfetiva } from './config';
import { resumoProducao, type ModeloRdo, type Textos } from './modelo';
import { CINZA2, Folha } from './pdfBase';

export interface ImagemRel { dataUrl: string; w: number; h: number }

export function gerarPdf(m: ModeloRdo, imagens: Record<string, ImagemRel>, tx: Textos, comprimir = true): jsPDF {
  const f = new Folha(tx, comprimir);
  const cfg = m.config ?? configEfetiva(null);
  const sec = cfg.secoes;
  const ind = m.individual;
  const doc = m.doc ?? {};
  const W = f.W;

  // ---------------- situação das áreas (RDO Geral)
  if (!ind && sec.quadro_areas && m.areas.length) {
    f.faixa(tx.t('rel.situacaoAreas'));
    f.tabela([tx.t('ind.area'), tx.t('rel.status'), tx.t('area.registros'), tx.t('pdfp.observacao')], [62, 42, 24, W - 128],
      m.areas.map((a) => ({ celulas: [a.nome, a.semAtividade ? tx.t('rel.semAtividade') : a.statusTexto, a.semAtividade ? '--' : String(a.registros.length),
        a.semOcorrencia ? `${tx.t('area.semOcorrencia')}${a.observacao ? `: ${a.observacao}` : ''}` : a.motivoDevolucao && a.status === 'devolvido' ? `${tx.t('area.devolvidaPor')}: ${a.motivoDevolucao}` : '--'] })),
      ['l', 'c', 'c', 'l']);
    f.espaco(4);
  }

  // ---------------- condições do dia
  const conds = m.condicoes ?? [];
  if (conds.length) {
    const porFiscal = !ind || ind.escopo === 'area';
    f.faixa(tx.t('cond.titulo'));
    const larg = [...(ind ? [] : [32]), ...(porFiscal ? [38] : []), 22, 22, 30, 16, 18];
    larg.push(W - larg.reduce((a, b) => a + b, 0));
    f.tabela([...(ind ? [] : [tx.t('ind.area')]), ...(porFiscal ? [tx.t('ind.fiscal')] : []), tx.t('pdfc.manha'), tx.t('pdfc.tarde'), tx.t('cond.condicao'),
      tx.t('cond.efetivo'), tx.t('pdfp.chuvaMm'), tx.t('pdfp.observacao')], larg,
      conds.map((c) => ({ celulas: [...(ind ? [] : [c.area]), ...(porFiscal ? [c.fiscal] : []), c.manha || '--', c.tarde || '--', c.condicao || '--',
        c.efetivo || '--', c.pluviometria || '--', c.observacao || '--'] })),
      [...(ind ? [] : ['l' as const]), ...(porFiscal ? ['l' as const] : []), 'c', 'c', 'c', 'c', 'c', 'l']);
    f.espaco(4);
  }

  // ---------------- registros (por área)
  let nFoto = 1;
  if (sec.registros) {
    const areas = m.areas.filter((a) => ind || !a.semAtividade);
    if (areas.length) f.faixa(ind ? tx.t('area.registros') : tx.t('pdfp.registrosAreas'));
    for (const a of areas) {
      if (!ind) f.subfaixa(a.nome.toUpperCase(), a.statusTexto, CINZA2);
      if (a.motivoDevolucao && a.status === 'devolvido') f.blocoTexto(`${tx.t('area.devolvidaPor')}:`, a.motivoDevolucao);
      if (a.semOcorrencia) { f.blocoTexto(`${tx.t('area.semOcorrenciaDeclarada')}:`, a.observacao || '--'); continue; }
      if (!a.registros.length) { f.blocoTexto(`${a.nome}:`, tx.t('rel.semRegistrosArea')); continue; }
      a.registros.forEach((r, i) => {
        f.subfaixa(`${i + 1}. ${r.formulario}`, `${tx.t('rel.responsavel')}: ${r.autor} - ${tx.t('rel.versaoForm', { n: r.versao })}`);
        f.campos(r.linhas.map((l) => ({ rotulo: l.rotulo, valor: l.valor })));
        if (sec.fotos && r.fotos.length) {
          f.espaco(2);
          const torre = r.linhas.find((l) => l.tipo === 'estrutura')?.valor;
          nFoto = f.fotos(r.fotos.map((x) => ({ path: x.path, legenda: torre ? `${x.legenda} - ${torre}` : x.legenda })), imagens, nFoto, cfg.fotos_por_linha === 1 ? 1 : cfg.fotos_por_linha === 2 ? 2 : 3);
        }
        f.espaco(3);
      });
    }
    f.espaco(2);
  }

  // ---------------- produção do dia
  if (sec.producao && m.producao?.length) {
    f.faixa(tx.t('prod.doDia'));
    const grupos = resumoProducao(m.producao);
    const fmt = (v: number) => v.toLocaleString(m.idioma ?? 'pt-BR', { maximumFractionDigits: 3 });
    f.tabela([tx.t('prod.atividade'), tx.t('pdfc.und'), tx.t('pdfc.qtdAbrev'), tx.t('prod.torres')], [76, 18, 20, W - 114],
      grupos.map((g) => ({ celulas: [g.atividade, g.unidade === 'torre' ? 'Tr' : g.unidade, fmt(g.total), g.torres.join(', ') || '--'] })), ['l', 'c', 'c', 'l']);
    f.espaco(4);
  }

  // ---------------- ocorrências
  if (sec.ocorrencias && m.ocorrencias?.length) {
    f.faixa(tx.t('menu.ocorrencias'));
    f.tabela([tx.t('oc.campo.titulo'), ...(ind ? [] : [tx.t('oc.campo.area')]), tx.t('oc.campo.gravidade'), tx.t('rel.status'), tx.t('oc.campo.prazo')],
      ind ? [W - 82, 24, 32, 26] : [W - 120, 38, 24, 32, 26],
      m.ocorrencias.map((o) => ({ celulas: [`${o.tipo}: ${o.titulo}${o.responsavel ? ` (${o.responsavel})` : ''}`, ...(ind ? [] : [o.area]), o.gravidade, o.status, o.prazo ?? '--'] })),
      ind ? ['l', 'c', 'c', 'c'] : ['l', 'l', 'c', 'c', 'c']);
    f.espaco(4);
  }

  // ---------------- justificativa / histórico (RDO Geral)
  if (!ind && m.justificativa) f.blocoTexto(`${tx.t('rdo.justificativa')}:`, m.justificativa);
  if (!ind && sec.historico && m.historico.length) {
    f.faixa(tx.t('rel.historico'));
    f.tabela([tx.t('pdfp.quando'), tx.t('pdfp.alvo'), tx.t('pdfp.mudanca'), tx.t('pdfp.quemMotivo')], [28, 36, 52, W - 116],
      m.historico.map((h) => ({ celulas: [h.em, h.alvo, `${h.de ? `${h.de} > ` : ''}${h.para}`, h.justificativa ? `${h.ator}: ${h.justificativa}` : h.ator] })), ['c', 'l', 'l', 'l']);
    f.espaco(4);
  }
  if (ind && ind.naFila > 0) { f.fonte(7.5, 'italic'); f.garantir(6); f.doc.text(tx.t('ind.naFila', { count: ind.naFila }), f.M, f.y + 3); f.espaco(7); }

  // ---------------- assinaturas
  const separa = (x: string) => { const [nome, ...cargo] = x.split('|'); return { nome: nome!.trim(), cargo: cargo.join('|').trim() }; };
  const ass = ind
    ? [{ nome: ind.escopo === 'meus' ? ind.fiscal : '', cargo: `${tx.t('ind.fiscal')} - ${ind.area}` }, ...cfg.assinaturas.map(separa)].slice(0, 4)
    : sec.assinaturas ? cfg.assinaturas.map(separa) : [];
  if (ass.length) f.assinaturas(ass);

  // ---------------- cabeçalho do contrato e rodapé
  const titulo = ind ? `${tx.t(ind.escopo === 'meus' ? 'ind.tituloMeu' : 'ind.tituloArea')} - ${ind.area}`
    : [cfg.subtitulo, `${tx.t('rdo.geral')} - ${m.statusTexto}${m.versao > 0 ? ` (v${m.versao})` : ''}${m.parcial ? ` - ${tx.t('rdo.parcial')}` : ''}`].filter(Boolean).join(' · ');
  f.cabecalhoERodape({
    organizacao: m.organizacao, titulo: cfg.titulo ?? tx.t('pdfc.titulo'), subtitulo: titulo.toUpperCase(),
    numero: m.numero || '--', data: m.data, diaSemana: doc.diaSemana ?? '',
    linhas: [
      [[`${tx.t('rel.obra')}:`, `${m.obraCodigo} - ${m.obraNome}`], [`${tx.t('pdfc.dataOs')}:`, doc.dataOs ?? '--'], [`${tx.t('pdfc.inicio')}:`, doc.inicio ?? '--']],
      [[`${tx.t('pdfc.contrato')}:`, [doc.contrato, doc.cliente && `${tx.t('pdfc.cliente')}: ${doc.cliente}`].filter(Boolean).join(' - ') || '--'], null, [`${tx.t('pdfc.termino')}:`, doc.termino ?? '--']],
      [ind ? [`${tx.t('ind.fiscal')}:`, ind.escopo === 'meus' ? ind.fiscal : tx.t('ind.todosFiscais')] : [`${tx.t('pdfp.emitidoPor')}:`, m.organizacao],
        [`${tx.t('rel.status')}:`, ind ? m.areas[0]?.statusTexto ?? '--' : m.statusTexto], [`${tx.t('pdfc.duracao')}:`, doc.duracao ?? '--']],
    ],
    clima: { manha: doc.clima?.manha ?? null, tarde: doc.clima?.tarde ?? null, pluviometria: doc.clima?.pluviometria ?? '--', horario: doc.horario || '--' },
    rodapeEsq: `RDO Integrado - ${tx.t('rel.emitidoEm')} ${m.emitidoEm}${cfg.rodape ? ` - ${cfg.rodape}` : ''}`,
    codigo: cfg.codigo_documento, revisao: cfg.revisao_documento,
  });
  return f.doc;
}
