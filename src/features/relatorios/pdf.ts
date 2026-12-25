/**
 * PDF do RDO (A4 retrato): Geral e de cada área, com a mesma base visual do RDO de construtora.
 * Seções e campos seguem o modelo do administrador. Regras: medir antes de desenhar; nenhum título
 * órfão; tabelas repetem o cabeçalho; o que não foi preenchido sai como "Não informado".
 */
import type { jsPDF } from 'jspdf';
import { configEfetiva } from './config';
import type { FotoRel, LinhaAtividade, ModeloRdo, Textos } from './modelo';
import { CINZA2, Folha, type LinhaTabela } from './pdfBase';

export interface ImagemRel { dataUrl: string; w: number; h: number; formato?: 'PNG' | 'JPEG' }

export function gerarPdf(m: ModeloRdo, imagens: Record<string, ImagemRel>, tx: Textos, comprimir = true): jsPDF {
  const f = new Folha(tx, comprimir);
  const cfg = m.config ?? configEfetiva(null);
  const sec = cfg.secoes;
  const ind = m.individual;
  const doc = m.doc ?? {};
  const W = f.W;
  const NI = tx.t('dia.naoInformado');
  const fotosNoFim = cfg.layout === 'construtora';
  const porLinha = cfg.fotos_por_linha;
  let nFoto = 1;

  const situacoes = () => {
    f.faixa(tx.t('rel.situacaoAreas'));
    f.tabela([tx.t('ind.area'), tx.t('rel.status'), tx.t('doc.atividadesN'), tx.t('menu.ocorrencias')], [62, 50, 22, W - 134],
      m.areas.map((a) => ({ celulas: [a.nome, a.semAtividade ? NI : a.semOcorrencia ? `${tx.t('fin.semAtividadeDeclarada')}${a.observacao ? `: ${a.observacao}` : ''}` : a.statusTexto,
        a.semAtividade ? '--' : String(a.registros.length), a.ocorrencias === 'ha' ? tx.t('doc.haOcorrencia') : a.ocorrencias === 'nenhuma' ? tx.t('doc.semOcorrencia') : NI] })), ['l', 'c', 'c', 'c']);
    f.espaco(4);
  };

  const condicoes = () => {
    f.faixa(tx.t('doc.condicoesDia'));
    const c = m.condicoes?.[0];
    f.campos([
      { rotulo: tx.t('cond.manha'), valor: c?.manha || NI }, { rotulo: tx.t('cond.tarde'), valor: c?.tarde || NI },
      { rotulo: tx.t('cond.condicao'), valor: m.condicaoTrabalho || NI }, { rotulo: tx.t('cond.pluviometria'), valor: c?.pluviometria || NI },
      ...(m.observacoesGerais ? [{ rotulo: tx.t('dia.observacoes'), valor: `${m.observacoesGerais}\n`.trimEnd() }] : []),
    ]);
    f.espaco(4);
  };

  const efetivo = () => {
    const l = m.efetivo;
    const mao = sec.efetivo, eq = sec.equipamentos;
    if (!mao && !eq) return;
    const de = (c: string) => (l ?? []).filter((x) => x.categoria === c);
    const soma = (c: string) => de(c).reduce((s, x) => s + x.quantidade, 0);
    if (mao) {
      f.faixa(tx.t('pdfc.efetivo'));
      if (!l) f.blocoTexto(`${tx.t('pdfc.efetivo')}:`, NI);
      else {
        const linhas = (c: string) => de(c).map((x) => [x.empresa, x.descricao, String(x.quantidade)]);
        f.duasColunas([tx.t('pdfc.maoIndireta'), tx.t('pdfc.maoDireta')], [tx.t('pdfc.empresa'), tx.t('pdfc.funcao'), tx.t('pdfc.qtd')], [linhas('indireta'), linhas('direta')],
          [`${tx.t('pdfc.total')}: ${soma('indireta')}`, `${tx.t('pdfc.total')}: ${soma('direta')}`]);
        f.garantir(6); f.fonte(8, 'bold'); f.doc.text(`${tx.t('pdfc.totalIndDir')}: ${soma('indireta') + soma('direta')}`, f.M + W - 2, f.y + 4, { align: 'right' });
        f.espaco(7);
      }
    }
    if (eq) {
      f.faixa(tx.t('pdfc.equipamentos'), 5);
      const e = de('equipamento');
      if (!e.length) f.blocoTexto(`${tx.t('pdfc.equipamentos')}:`, l ? tx.t('doc.nenhumEquipamento') : NI);
      else {
        f.tabela([tx.t('pdfc.empresa'), tx.t('pdfc.descricao'), tx.t('pdfc.qtd')], [50, W - 70, 20], [...e.map((x) => ({ celulas: [x.empresa, x.descricao, String(x.quantidade)] })),
          { grupo: true, celulas: ['', tx.t('pdfc.total'), String(soma('equipamento'))] }], ['l', 'l', 'c']);
      }
      f.espaco(4);
    }
  };

  // Com o detalhamento ligado, a tabela traz só o começo de descrições muito longas
  const resumir = (d: string) => (sec.registros && d.length > 260 ? `${d.slice(0, 260).replace(/\s+\S*$/, '')}... (${tx.t('doc.verDetalhe')})` : d);
  const tabelaAtividades = (linhas: LinhaAtividade[]) => {
    const comPlan = linhas.some((l) => l.planejada !== '--') && !cfg.campos_ocultos.includes('quantidade_planejada');
    const comCodigo = linhas.some((l) => l.codigo);
    const out: LinhaTabela[] = [];
    let grupo = '';
    const vazias = Array<string>(comPlan ? 4 : 3).fill('');
    for (const a of linhas) {
      if (a.grupo !== grupo) {
        grupo = a.grupo;
        out.push({ grupo: true, celulas: [...(comCodigo ? [a.codigo.split('.').slice(0, -1).join('.') || a.codigo] : []), grupo, ...vazias] });
      }
      out.push({ celulas: [...(comCodigo ? [a.codigo || '--'] : []), a.nome, a.unidade, ...(comPlan ? [a.planejada] : []), a.quantidade, resumir(a.descricao) || '--'] });
    }
    const fixas = [...(comCodigo ? [14] : []), comCodigo ? 58 : 68, 13, ...(comPlan ? [16] : []), 16];
    f.tabela([...(comCodigo ? [tx.t('pdfc.item')] : []), tx.t('pdfc.atividade'), tx.t('pdfc.und'), ...(comPlan ? [tx.t('doc.prev')] : []), tx.t('pdfc.qtdAbrev'), tx.t('pdfc.descricao')],
      [...fixas, W - fixas.reduce((a, b) => a + b, 0)], out, [...(comCodigo ? ['c' as const] : []), 'l', 'c', ...(comPlan ? ['c' as const] : []), 'c', 'l']);
  };

  const comentario = (nome: string | null, contratada: string | null, contratante: string | null) => {
    f.faixa(nome ? `${tx.t('pdfc.comentarios')} - ${nome}` : tx.t('pdfc.comentarios'), 5, 20);
    f.blocoTexto(`${tx.t('coment.contratada')}:`, contratada || '--');
    f.blocoTexto(`${tx.t('coment.contratante')}:`, contratante || '--');
    f.espaco(2);
  };

  const atividades = () => {
    const blocos = (m.blocos ?? []).filter((b) => !ind || b.atividades.length);
    for (const b of blocos) {
      f.faixa(b.nome, 5.5, 26);
      f.faixa(tx.t('pdfc.atividades'), 5);
      if (b.atividades.length) tabelaAtividades(b.atividades);
      else f.blocoTexto(`${tx.t('pdfc.atividades')}:`, NI);
      f.espaco(4);
      if (!ind && sec.comentarios && blocos.length > 1 && (b.contratada || b.contratante || fotosNoFim)) comentario(b.nome, b.contratada, b.contratante);
    }
  };

  const fotosDe = (lista: FotoRel[]) => { if (sec.fotos && !fotosNoFim && lista.length) { f.espaco(2); nFoto = f.fotos(lista, imagens, nFoto, porLinha); } };

  const registros = () => {
    const areas = m.areas.filter((a) => a.registros.length || a.semOcorrencia || a.motivoDevolucao || ind);
    if (!areas.length) return;
    f.faixa(ind ? tx.t('doc.detalhe') : tx.t('pdfp.registrosAreas'), 6, sec.fotos && !fotosNoFim && areas[0]!.registros[0]?.fotos.length ? 42 + f.alturaFotos(porLinha) : 24);
    for (const a of areas) {
      if (sec.fotos && !fotosNoFim && a.registros[0]?.fotos.length) f.garantir(40 + f.alturaFotos(porLinha));   // nome da área nunca fica sozinho no pé
      if (!ind) f.subfaixa(a.nome.toUpperCase(), a.statusTexto, CINZA2);
      if (a.motivoDevolucao && a.status === 'devolvido') f.blocoTexto(`${tx.t('area.devolvidaPor')}:`, a.motivoDevolucao);
      if (a.semOcorrencia && !a.registros.length) { f.blocoTexto(`${tx.t('fin.semAtividadeDeclarada')}:`, a.observacao || '--'); continue; }
      if (!a.registros.length) { if (!m.blocos?.some((b) => b.atividades.length) || a.semAtividade) f.blocoTexto(`${a.nome}:`, NI); continue; }
      a.registros.forEach((r, i) => {
        if (sec.fotos && !fotosNoFim && r.fotos.length) f.garantir(30 + f.alturaFotos(porLinha));   // atividade e primeira foto na mesma página
        f.subfaixa(`${i + 1}. ${r.formulario}`, [r.situacao, r.autor].filter(Boolean).join(' - '));
        const linhas = r.linhas.filter((l) => !(r.situacao && (l.chave === 'atividade' || l.chave === 'situacao')));
        f.campos([...linhas, ...(r.documentos ? [{ rotulo: tx.t('doc.anexos'), valor: tx.t('doc.anexosN', { count: r.documentos }) }] : [])].map((l) => ({ rotulo: l.rotulo, valor: l.valor })));
        fotosDe(r.fotos);
        f.espaco(3);
      });
    }
    f.espaco(2);
  };

  const impedimentos = () => {
    const i = m.impedimentos;
    if (!i) return;
    const tot = i.linhas.reduce((s, x) => s + x.torres, 0);
    const pct = (n: number) => (i.total ? `${((n / i.total) * 100).toFixed(1).replace('.', ',')}%` : '--');
    f.faixa(tx.t('pdfc.impedimentos'), 5, 45);
    f.tabela([tx.t('pdfc.impedimento'), tx.t('pdfc.torres'), '%'], [W - 60, 30, 30], [...i.linhas.map((x) => ({ celulas: [x.rotulo, String(x.torres), pct(x.torres)] })),
      { grupo: true, celulas: [tx.t('pdfc.totalImpedidas'), String(tot), pct(tot)] }, { grupo: true, celulas: [tx.t('pdfc.totalLiberadas'), String(Math.max(0, i.total - tot)), pct(Math.max(0, i.total - tot))] }], ['l', 'c', 'c']);
    f.espaco(4);
  };

  const ocorrencias = () => {
    const l = m.ocorrencias ?? [];
    f.faixa(tx.t('menu.ocorrencias'));
    if (l.length) {
      f.tabela([tx.t('oc.campo.titulo'), ...(ind ? [] : [tx.t('oc.campo.area')]), tx.t('oc.campo.gravidade'), tx.t('rel.status'), tx.t('oc.campo.responsavel'), tx.t('oc.campo.prazo')],
        ind ? [W - 114, 20, 28, 44, 22] : [W - 144, 30, 20, 28, 44, 22],
        l.map((o) => ({ celulas: [[`${o.tipo} (${o.categoria}): ${o.titulo}`, o.local, o.descricao].filter(Boolean).join('\n'), ...(ind ? [] : [o.area]), o.gravidade, o.status, o.responsavel ?? '--', o.prazo ?? '--'] })),
        ind ? ['l', 'c', 'c', 'l', 'c'] : ['l', 'l', 'c', 'c', 'l', 'c']);
      fotosDe(l.flatMap((o) => o.fotos ?? []));
    }
    const nenhuma = m.areas.filter((a) => a.ocorrencias === 'nenhuma').map((a) => a.nome);
    const silencio = m.areas.filter((a) => a.ocorrencias !== 'nenhuma' && a.ocorrencias !== 'ha').map((a) => a.nome);
    const pares = [...(nenhuma.length ? [{ rotulo: tx.t('doc.semOcorrencia'), valor: nenhuma.join(', ') }] : []), ...(silencio.length ? [{ rotulo: NI, valor: silencio.join(', ') }] : [])];
    if (pares.length) f.campos(pares);
    f.espaco(4);
  };

  const aprovacoes = () => {
    if (!m.aprovacoes?.length) return;
    f.faixa(tx.t('doc.validacao'));
    f.tabela([tx.t('ind.area'), tx.t('rel.status'), tx.t('doc.enviadoPor'), tx.t('doc.aprovadoPor')], [44, 42, 52, W - 138], m.aprovacoes.map((a) => ({ celulas: [a.area, a.situacao, a.enviado, a.aprovado] })), ['l', 'c', 'l', 'l']);
    f.espaco(4);
  };

  if (!ind && sec.quadro_areas && !fotosNoFim) situacoes();
  if (sec.condicoes) condicoes();
  if (!ind) efetivo();
  if (sec.atividades) atividades();
  if (!ind && sec.impedimentos) impedimentos();
  if (sec.registros) registros();
  if (sec.ocorrencias) ocorrencias();
  if (!ind && sec.comentarios && (m.blocos?.length ?? 0) <= 1) comentario(null, m.blocos?.[0]?.contratada ?? null, m.blocos?.[0]?.contratante ?? null);
  if (!ind && m.justificativa) f.blocoTexto(`${tx.t('rdo.justificativa')}:`, m.justificativa);
  if (sec.historico) aprovacoes();
  if (sec.fotos && fotosNoFim) {
    const todas = [...m.areas.flatMap((a) => a.registros.flatMap((r) => r.fotos.map((x) => ({ ...x, legenda: ind ? x.legenda : `${a.nome} - ${x.legenda}` })))), ...(m.ocorrencias ?? []).flatMap((o) => o.fotos ?? [])];
    if (todas.length) { f.faixa(tx.t('pdfc.fotos'), 5, 55); f.espaco(3); f.fotos(todas, imagens, 1, 3); }
  }
  if (ind && ind.naFila > 0) { f.garantir(6); f.fonte(7.5, 'italic'); f.doc.text(tx.t('ind.naFila', { count: ind.naFila }), f.M, f.y + 3); f.espaco(7); }
  if (sec.assinaturas) {
    const modelo = cfg.assinaturas.map((x) => { const [nome, ...cargo] = x.split('|'); return { nome: nome!.trim(), cargo: cargo.join('|').trim() }; });
    const ap = m.aprovacoes?.[0];
    f.assinaturas(ind ? [{ nome: ind.fiscal === '-' ? '' : ind.fiscal, cargo: `${tx.t('rel.responsavel')} - ${ind.area}` }, ...(modelo.length ? modelo : [{ nome: ap && ap.aprovado !== '--' ? ap.aprovado.split(' - ')[0]! : '', cargo: tx.t('doc.aprovacao') }])].slice(0, 4)
      : modelo.length ? modelo : [{ nome: '', cargo: tx.t('pdfc.contratada') }, { nome: '', cargo: tx.t('pdfc.contratante') }]);
  }

  const sub = ind ? `${tx.t('ind.tituloArea')} - ${ind.area}` : cfg.subtitulo ?? (fotosNoFim ? '' : `${tx.t('rdo.geral')} - ${m.statusTexto}${m.versao > 0 ? ` (v${m.versao})` : ''}${m.parcial ? ` - ${tx.t('rdo.parcial')}` : ''}`);
  const logo = (p: string | null | undefined) => (p ? imagens[p] ?? null : null);
  f.cabecalhoERodape({
    organizacao: m.organizacao, titulo: cfg.titulo ?? tx.t('pdfc.titulo'), subtitulo: sub.toUpperCase(), numero: m.numero || '--', data: m.data, diaSemana: doc.diaSemana ?? '',
    linhas: [
      [[`${tx.t('pdfc.contrato')}:`, doc.contrato || NI], [`${tx.t('pdfc.dataOs')}:`, doc.dataOs ?? '--'], [`${tx.t('pdfc.inicio')}:`, doc.inicio ?? '--']],
      [[`${tx.t('pdfc.projeto')}:`, `${m.obraCodigo} - ${m.obraNome}`], [`${tx.t('rel.status')}:`, m.statusTexto], [`${tx.t('pdfc.termino')}:`, doc.termino ?? '--']],
      [ind ? [`${tx.t('rel.responsavel')}:`, ind.fiscal || '--'] : [`${tx.t('pdfc.cliente')}:`, doc.cliente || '--'], null, [`${tx.t('pdfc.duracao')}:`, doc.duracao ?? '--']],
    ],
    clima: { manha: doc.clima?.manha ?? null, tarde: doc.clima?.tarde ?? null, pluviometria: doc.clima?.pluviometria ?? '--', horario: doc.horario || '--' },
    rodapeEsq: `RDO Integrado - ${tx.t('rel.emitidoEm')} ${m.emitidoEm}${m.versao > 0 ? ` - v${m.versao}` : ''}${cfg.rodape ? ` - ${cfg.rodape}` : ''}`,
    codigo: cfg.codigo_documento, revisao: cfg.revisao_documento, logoEsquerda: logo(m.logos?.esquerda), logoDireita: logo(m.logos?.direita),
  });
  return f.doc;
}
