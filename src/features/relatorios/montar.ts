/**
 * Monta o relatório (RDO Geral ou de uma área) com o que está na tela: cópia do servidor + aparelho.
 * Uma única montagem para todos os documentos; não depende de internet nem do andamento das outras áreas.
 */
import type { Anexo, Area, Estrutura, Obra, Rdo, RdoArea, Trecho } from '@/lib/dados';
import type { RegistroDia, ValoresDia } from '@/lib/dia';
import { somarEfetivo } from '@/lib/efetivo';
import { campos, type Esquema } from '@/lib/esquema';
import { atividadesDoBloco } from '@/lib/nucleo';
import type { Ocorrencia } from '@/lib/ocorrencias';
import type { Atividade, LinhaProducao } from '@/lib/producao';
import type { LinhaEfetivo, Nucleo } from '@/offline/db';
import type { ConfigEfetiva } from './config';
import { compararCodigo, dadosDoc, unidadeRdo } from './construtora';
import { aplicarConfig, linhasDoRegistro, type BlocoRel, type FotoRel, type LinhaAtividade, type LinhaRel, type ModeloRdo, type RegistroRel, type Textos } from './modelo';

type I18n = Record<string, string> | null | undefined;
const texto = (v: I18n, idioma: string) => (v ? v[idioma] ?? v['pt-BR'] ?? Object.values(v)[0] ?? '' : '');
export const IMPEDIMENTOS_TORRE = ['projeto', 'fundiario', 'equipe_campo', 'situacao_combinada', 'ambiental'] as const;

export interface EntradaDocumento {
  idioma: string; emitidoEm: string; organizacao: string; projeto: string | null;
  obra: Obra; data: string; dataTexto: string; numero: string | null;
  rdo: Rdo | null; rdoAreas: RdoArea[]; areas: Area[];
  dia: ValoresDia; efetivo: LinhaEfetivo[];
  registros: RegistroDia[]; producaoAntiga: (LinhaProducao & { area_id: string })[];
  anexos: Anexo[]; fotosLocais: { id: string; registro_id: string; campo: string; mime: string; alvo?: string }[];
  anexosOcorrencias: { id: string; ocorrencia_id: string; storage_path: string; mime: string }[];
  ocorrencias: Ocorrencia[]; trechos: Trecho[]; estruturas: Estrutura[]; atividades: Atividade[];
  versoes: Record<string, { numero: number; esquema: Esquema; formulario: I18n }>;
  pessoas: { id: string; nome: string }[]; usuario: { id: string; nome: string };
  naFila: number; config: ConfigEfetiva; logos: { organizacao: string | null; construtora: string | null };
}
export interface Alvo { area: string | null; soMeus?: boolean }

export function montarModelo(e: EntradaDocumento, alvo: Alvo, tx: Textos): ModeloRdo {
  const L = e.idioma;
  const fmt = (v: number) => v.toLocaleString(L, { maximumFractionDigits: 3 });
  const eu = e.usuario.id;
  const autorDe = (r: { autorId?: string | null }) => r.autorId ?? eu;           // sem autor = ainda no aparelho
  const nome = (id: string | null | undefined) => (!id ? '-' : id === eu ? e.usuario.nome : e.pessoas.find((p) => p.id === id)?.nome ?? '-');
  const quando = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString(L, { dateStyle: 'short', timeStyle: 'short' }) : '');
  const cfg = e.config;
  const oculto = (k: string) => cfg.campos_ocultos.includes(k);
  const torre = (id: string | null | undefined) => e.estruturas.find((x) => x.id === id)?.numero ?? null;
  const atv = (id: string | null | undefined) => e.atividades.find((a) => a.id === id);
  const bloco = (id: string | null | undefined) => e.trechos.find((b) => b.id === id)?.nome;
  const nomeArea = (id: string) => texto(e.areas.find((a) => a.id === id)?.nome_i18n, L);

  const areas = alvo.area ? e.areas.filter((a) => a.id === alvo.area) : e.areas;
  const ids = new Set(areas.map((a) => a.id));
  const registros = e.registros.filter((r) => ids.has(r.area_id) && (!alvo.soMeus || autorDe(r) === eu));
  const producao = e.producaoAntiga.filter((p) => ids.has(p.area_id) && (!alvo.soMeus || p.local || p.autor_id === eu));
  const ocorrencias = e.ocorrencias.filter((o) => ids.has(o.area_id) && o.status !== 'cancelada' && (!alvo.soMeus || !o.autor_id || o.autor_id === eu));

  const nomeAtividade = (n: Nucleo) => { const a = atv(n.atividade_id); return a ? `${a.grupo ? `${a.grupo} - ` : ''}${texto(a.nome_i18n, L)}` : n.atividade_texto || tx.t('atv.semNome'); };

  function linhasNucleo(n: Nucleo): LinhaRel[] {
    const a = atv(n.atividade_id); const un = a?.unidade ?? n.unidade ?? '';
    const q = (v: number | undefined) => (v === undefined ? '' : `${fmt(v)} ${un}`.trim());
    const l = (chave: string, rotulo: string, valor: string | undefined, tipo = 'texto'): LinhaRel | null => (valor ? { chave, rotulo, valor, tipo } : null);
    const todas = [
      l('torre', tx.t('prod.torre'), torre(n.estrutura_id) ?? undefined, 'estrutura'),
      l('bloco', tx.t('atv.bloco'), bloco(n.trecho_id)),
      !oculto('frente') && l('frente', tx.t('atv.frente'), n.frente),
      l('atividade', tx.t('atv.atividade'), nomeAtividade(n)),
      l('situacao', tx.t('atv.situacao'), n.situacao && tx.t(`atv.sit.${n.situacao}`)),
      !oculto('quantidade_planejada') && l('quantidade_planejada', tx.t('atv.planejada'), q(n.quantidade_planejada)),
      l('quantidade_executada', tx.t('atv.quantidade'), q(n.quantidade_executada)),
      !oculto('empresa') && l('empresa', tx.t('atv.empresa'), n.empresa),
      !oculto('responsavel') && l('responsavel', tx.t('atv.responsavel'), n.responsavel),
      !oculto('efetivo') && l('efetivo', tx.t('atv.efetivo'), n.efetivo === undefined ? '' : String(n.efetivo)),
      !oculto('equipamentos') && l('equipamentos', tx.t('atv.equipamentos'), n.equipamentos),
      !oculto('horas_trabalhadas') && l('horas_trabalhadas', tx.t('atv.horas'), n.horas_trabalhadas === undefined ? '' : fmt(n.horas_trabalhadas)),
      l('motivo_paralisacao', tx.t('atv.motivo'), n.motivo_paralisacao),
      !oculto('paralisacao') && l('horas_paralisadas', tx.t('atv.horasParadas'), n.horas_paralisadas === undefined ? '' : fmt(n.horas_paralisadas)),
      !oculto('descricao') && l('descricao', tx.t('atv.descricao'), n.descricao),
    ];
    return todas.filter((x): x is LinhaRel => Boolean(x));
  }

  const legenda = (t: string, local: string | null) => (local ? `${local} - ${t}` : t);
  function registroRel(r: RegistroDia): RegistroRel {
    const v = e.versoes[r.versao];
    const especificas = v ? linhasDoRegistro(v.esquema, r.dados, (c) => texto(c.rotulo, L), tx, e.estruturas) : [];
    const n = r.nucleo;
    const titulo = n ? nomeAtividade(n) : texto(v?.formulario, L) || tx.t('atv.registroAnterior');
    const local = n ? torre(n.estrutura_id) : especificas.find((x) => x.tipo === 'estrutura')?.valor ?? null;
    const locais = e.fotosLocais.filter((f) => f.registro_id === r.id && f.alvo !== 'ocorrencia');
    const remotos = e.anexos.filter((a) => a.registro_id === r.id && !locais.some((f) => f.id === a.id));
    const rotuloCampo = (k: string) => texto(v ? campos(v.esquema).find((c) => c.chave === k)?.rotulo : null, L);
    const fotos: FotoRel[] = [
      ...remotos.filter((a) => a.mime.startsWith('image/')).map((a) => ({ path: a.storage_path, mime: a.mime, legenda: legenda(n ? titulo : rotuloCampo(a.campo_chave), local) })),
      ...locais.filter((f) => f.mime.startsWith('image/')).map((f) => ({ path: `local:${f.id}`, mime: f.mime, legenda: legenda(n ? titulo : rotuloCampo(f.campo), local) })),
    ];
    return {
      id: r.id, formulario: titulo, versao: v?.numero ?? 0, autor: nome(autorDe(r)), situacao: n?.situacao && tx.t(`atv.sit.${n.situacao}`),
      linhas: n ? [...linhasNucleo(n), ...(oculto('especificos') ? [] : especificas), ...(n.observacoes && !oculto('observacoes') ? [{ chave: 'observacoes', rotulo: tx.t('atv.observacoes'), valor: n.observacoes, tipo: 'texto_longo' }] : [])] : especificas,
      fotos, documentos: remotos.filter((a) => !a.mime.startsWith('image/')).length + locais.filter((f) => !f.mime.startsWith('image/')).length,
    };
  }

  // ---------------- tabela de atividades por bloco
  interface Item { atividade?: Atividade; livre?: string; area: string; bloco?: string; n: Nucleo }
  const itens: Item[] = [
    ...registros.filter((r) => r.nucleo).map((r) => ({ atividade: atv(r.nucleo!.atividade_id), livre: r.nucleo!.atividade_texto, area: r.area_id, bloco: r.nucleo!.trecho_id, n: r.nucleo! })),
    ...producao.map((p) => ({ atividade: atv(p.atividade_id), area: p.area_id, n: { atividade_id: p.atividade_id, estrutura_id: p.estrutura_id ?? undefined, quantidade_executada: p.quantidade, situacao: 'concluida', observacoes: p.observacao ?? undefined } as Nucleo })),
  ].filter((i) => alvo.area || !i.atividade || i.atividade.area_id === i.area);   // no Geral, a mesma atividade citada por outra área não conta duas vezes

  function linhaAtividade(a: Atividade | null, livre: string | null, area: string, lista: Item[]): LinhaAtividade {
    const porTorre = a?.por_estrutura;
    const soma = (k: 'quantidade_executada' | 'quantidade_planejada') => { const v = lista.map((i) => i.n[k]).filter((x): x is number => x !== undefined); return v.length ? v.reduce((s, x) => s + x, 0) : null; };
    const concluidas = new Set(lista.filter((i) => i.n.situacao === 'concluida' && i.n.estrutura_id).map((i) => i.n.estrutura_id));
    const q = porTorre ? concluidas.size || null : soma('quantidade_executada');
    const plan = soma('quantidade_planejada');
    const partes: string[] = [];
    for (const s of ['concluida', 'em_andamento', 'paralisada', undefined] as const) {
      const g = lista.filter((i) => i.n.situacao === s);
      if (!g.length) continue;
      const ts = [...new Set(g.map((i) => torre(i.n.estrutura_id)).filter(Boolean))];
      const motivo = s === 'paralisada' ? [...new Set(g.map((i) => i.n.motivo_paralisacao).filter(Boolean))].join('; ') : '';
      const rotulo = s && s !== 'concluida' ? tx.t(`atv.sit.${s}`) : '';
      const corpo = [ts.join(', '), motivo].filter(Boolean).join(' - ');
      if (rotulo || corpo) partes.push([rotulo, corpo].filter(Boolean).join(': '));
    }
    const descricoes = [...new Set(lista.map((i) => i.n.descricao || (!i.livre && i.n.observacoes) || '').filter(Boolean))];
    return { codigo: a?.codigo ?? '', grupo: a?.grupo || `${tx.t('pdfc.semGrupo')}${!alvo.area && !a ? ` - ${nomeArea(area).toUpperCase()}` : ''}`, nome: a ? texto(a.nome_i18n, L) : livre || tx.t('atv.semNome'),
      unidade: unidadeRdo(a?.unidade ?? lista[0]?.n.unidade ?? ''), quantidade: q === null ? '--' : fmt(q), planejada: plan === null ? '--' : fmt(plan),
      descricao: [partes.join('; '), ...(oculto('descricao') ? [] : descricoes)].filter(Boolean).join(' - ') };
  }
  function tabela(doBloco: Item[], catalogo: Atividade[]): LinhaAtividade[] {
    const usadas = [...new Set(doBloco.map((i) => i.atividade).filter((a): a is Atividade => Boolean(a)))];
    const todas = [...new Set([...(cfg.catalogo_completo && !alvo.area ? catalogo : []), ...usadas])].sort((a, b) =>
      (a.codigo && b.codigo ? compararCodigo(a.codigo, b.codigo) : a.codigo ? -1 : b.codigo ? 1 : 0) || a.ordem - b.ordem);
    const livres = new Map<string, Item[]>();
    for (const i of doBloco) if (!i.atividade) { const k = `${i.area}|${(i.livre ?? '').trim().toLowerCase()}`; livres.set(k, [...(livres.get(k) ?? []), i]); }
    return [...todas.map((a) => linhaAtividade(a, null, a.area_id, doBloco.filter((i) => i.atividade === a))),
      ...[...livres.values()].map((g) => linhaAtividade(null, g[0]!.livre ?? null, g[0]!.area, g))];
  }
  const dia = (k: string) => (e.dia[k] as string | undefined) || null;
  const blocos: BlocoRel[] = e.trechos.length
    ? [...e.trechos.map((b) => ({ nome: b.nome, atividades: tabela(itens.filter((i) => i.bloco === b.id), atividadesDoBloco(e.atividades, b.catalogo, e.obra.catalogo)),
        contratada: dia(`comentario:${b.id}:contratada`), contratante: dia(`comentario:${b.id}:contratante`) })),
      ...(itens.some((i) => !i.bloco) ? [{ nome: tx.t('doc.semBloco'), atividades: tabela(itens.filter((i) => !i.bloco), []), contratada: null, contratante: null }] : [])]
    : [{ nome: `${e.obra.codigo} - ${e.obra.nome}`, atividades: tabela(itens, atividadesDoBloco(e.atividades, null, e.obra.catalogo)), contratada: dia('comentario_contratada'), contratante: dia('comentario_contratante') }];

  // ---------------- impedimentos: situação cadastrada das torres + impedimentos em aberto registrados
  const abertos = e.ocorrencias.filter((o) => o.tipo === 'impedimento' && (o.status === 'aberta' || o.status === 'em_andamento'));
  const contaImp = IMPEDIMENTOS_TORRE.map((k) => {
    const daTorre = new Set(e.estruturas.filter((x) => x.impedimento === k).map((x) => x.id));
    let extra = 0;
    for (const o of abertos.filter((x) => x.impedimento === k)) {
      if (o.torres_afetadas) extra += Math.max(0, o.torres_afetadas - (o.estrutura_id && daTorre.has(o.estrutura_id) ? 1 : 0));
      else if (o.estrutura_id) { if (!daTorre.has(o.estrutura_id)) { daTorre.add(o.estrutura_id); } }
    }
    return { rotulo: tx.t(`imp.tipo.${k}`), torres: daTorre.size + extra };
  });

  const condicoes = [{ clima_manha: dia('clima_manha'), clima_tarde: dia('clima_tarde'), pluviometria_mm: (e.dia.pluviometria_mm as number | undefined) ?? null }];
  const doc = dadosDoc(e.obra, e.data, L, condicoes);
  const ra = (id: string) => e.rdoAreas.find((x) => x.area_id === id);
  const st = (s: string) => tx.t(`area.status.${s}`);
  const areasRel = areas.map((a) => {
    const x = ra(a.id);
    const regs = registros.filter((r) => r.area_id === a.id);
    const vazia = !regs.length && !producao.some((p) => p.area_id === a.id);
    const s = x?.status ?? 'nao_iniciado';
    const status = s === 'nao_iniciado' && !vazia ? 'em_preenchimento' : s;
    return {
      chave: a.chave, nome: texto(a.nome_i18n, L), status, statusTexto: st(status), semOcorrencia: Boolean(x?.sem_ocorrencia), observacao: x?.observacao ?? null,
      motivoDevolucao: x?.motivo_devolucao ?? null, registros: regs.map(registroRel), semAtividade: vazia && !x?.sem_ocorrencia && (s === 'nao_iniciado' || s === 'em_preenchimento'),
      ocorrencias: ocorrencias.some((o) => o.area_id === a.id) ? 'ha' as const : e.dia[`sem_ocorrencia:${a.id}`] === true ? 'nenhuma' as const : 'nao_informado' as const,
    };
  });
  const [logoEsq, logoDir] = cfg.layout === 'construtora' ? [cfg.logo_path ?? e.logos.construtora ?? e.logos.organizacao, e.logos.organizacao] : [cfg.logo_path ?? e.logos.organizacao, e.logos.construtora];
  const temCondicao = dia('clima_manha') || dia('clima_tarde') || dia('condicao') || e.dia.pluviometria_mm !== undefined;
  const umaArea = alvo.area ? areasRel[0] : undefined;

  const m: ModeloRdo = {
    config: cfg, idioma: L, organizacao: e.organizacao, obraCodigo: e.obra.codigo, obraNome: e.obra.nome, numero: e.numero ?? '', data: e.dataTexto, emitidoEm: e.emitidoEm,
    status: umaArea?.status ?? e.rdo?.status ?? 'em_preenchimento', statusTexto: umaArea ? (umaArea.semAtividade ? tx.t('dia.naoInformado') : umaArea.statusTexto) : tx.t(`rdo.status.${e.rdo?.status ?? 'em_preenchimento'}`),
    parcial: Boolean(e.rdo?.parcial), justificativa: alvo.area ? null : e.rdo?.justificativa ?? null, versao: alvo.area ? 0 : e.rdo?.versao_atual ?? 0,
    areas: areasRel, historico: [],
    producao: itens.filter((i) => i.n.situacao === 'concluida' || i.n.quantidade_executada !== undefined).filter((i) => !i.atividade?.por_estrutura || i.n.situacao === 'concluida').map((i) => {
      const q = i.atividade?.por_estrutura ? 1 : i.n.quantidade_executada ?? 0;
      return { area: nomeArea(i.area), atividade: nomeAtividade(i.n), unidade: i.atividade?.unidade ?? i.n.unidade ?? '', torre: torre(i.n.estrutura_id), quantidade: q, quantidadeTexto: fmt(q), observacao: null };
    }),
    ocorrencias: ocorrencias.map((o) => {
      const locais = e.fotosLocais.filter((f) => f.registro_id === o.id && f.alvo === 'ocorrencia');
      const local = [torre(o.estrutura_id), o.frente, o.torres_afetadas ? tx.t('doc.nTorres', { count: o.torres_afetadas }) : null].filter(Boolean).join(' - ');
      return {
        tipo: tx.t(`oc.tipo.${o.tipo}`), titulo: o.titulo, descricao: o.descricao && o.descricao !== o.titulo ? o.descricao : null, local,
        categoria: o.impedimento ? tx.t(`imp.tipo.${o.impedimento}`) : tx.t(`oc.categoria.${o.categoria}`), gravidade: tx.t(`oc.gravidade.${o.gravidade}`), gravidadeChave: o.gravidade,
        status: tx.t(`oc.status.${o.status}`), area: nomeArea(o.area_id), prazo: o.prazo ? o.prazo.split('-').reverse().join('/') : null,
        responsavel: o.responsavel_nome ?? (o.responsavel_id ? nome(o.responsavel_id) : null),
        fotos: [...e.anexosOcorrencias.filter((a) => a.ocorrencia_id === o.id && a.mime.startsWith('image/') && !locais.some((f) => f.id === a.id)).map((a) => ({ path: a.storage_path, mime: a.mime, legenda: o.titulo })),
          ...locais.map((f) => ({ path: `local:${f.id}`, mime: f.mime, legenda: o.titulo }))],
      };
    }),
    condicoes: temCondicao ? [{ area: '', fiscal: '', manha: dia('clima_manha') ? tx.t(`cond.clima.${dia('clima_manha')}`) : '', tarde: dia('clima_tarde') ? tx.t(`cond.clima.${dia('clima_tarde')}`) : '',
      condicao: dia('condicao') ? tx.t(`cond.condicaoOp.${dia('condicao')}`) : '', efetivo: '', pluviometria: e.dia.pluviometria_mm !== undefined ? doc.clima.pluviometria : undefined, observacao: null }] : [],
    condicaoTrabalho: dia('condicao') ? tx.t(`cond.condicaoOp.${dia('condicao')}`) : null, observacoesGerais: dia('observacoes_gerais'),
    doc: { ...doc, horario: dia('horario_trabalho') ?? doc.horario },
    efetivo: e.efetivo.length ? somarEfetivo(e.efetivo) : null, blocos,
    impedimentos: alvo.area ? null : { linhas: contaImp, total: e.estruturas.length },
    aprovacoes: areas.map((a, i) => { const x = ra(a.id); const r = areasRel[i]!;
      return { area: r.nome, situacao: r.semAtividade ? tx.t('dia.naoInformado') : r.semOcorrencia ? `${tx.t('fin.semAtividadeDeclarada')} - ${r.statusTexto}` : r.statusTexto,
        enviado: x?.enviado_em ? `${nome(x.enviado_por)} - ${quando(x.enviado_em)}` : '--', aprovado: x?.aprovado_em && x.status === 'aprovado' ? `${nome(x.aprovado_por)} - ${quando(x.aprovado_em)}` : '--' }; }),
    logos: { esquerda: logoEsq, direita: cfg.logo_construtora && logoDir !== logoEsq ? logoDir : null },
    ...(alvo.area ? { individual: { fiscal: alvo.soMeus ? e.usuario.nome : [...new Set(registros.map((r) => nome(autorDe(r))))].join(', ') || nome(ra(alvo.area)?.enviado_por), area: nomeArea(alvo.area), escopo: alvo.soMeus ? 'meus' as const : 'area' as const, naFila: e.naFila } } : {}),
  };
  // O PDF de uma área traz sempre a área pedida, mesmo que o modelo do Geral a esconda
  return alvo.area ? { ...aplicarConfig({ ...m, config: { ...cfg, areas: null } }), config: cfg } : aplicarConfig(m);
}
