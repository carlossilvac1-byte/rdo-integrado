/** Modelo de dados do relatório (independente de PDF ou WhatsApp). */
import type { Campo, Esquema } from '@/lib/esquema';
import { campos, ehAnexo } from '@/lib/esquema';
import { valorTexto } from '@/lib/valores';
import { configEfetiva, type ConfigEfetiva } from './config';

export interface LinhaRel { rotulo: string; valor: string }
export interface FotoRel { path: string; legenda: string; mime: string }
export interface RegistroRel { formulario: string; versao: number; autor: string; linhas: LinhaRel[]; fotos: FotoRel[] }
export interface AreaRel { chave?: string; nome: string; status: string; statusTexto: string; semOcorrencia: boolean; observacao: string | null; motivoDevolucao: string | null; registros: RegistroRel[]; semAtividade?: boolean }
/** Condições do dia informadas por um fiscal (textos já traduzidos). */
export interface CondicaoRel { area: string; fiscal: string; manha: string; tarde: string; condicao: string; efetivo: string; observacao: string | null }
/** Relatório de um fiscal (ou da área), gerado no aparelho sem depender das outras áreas. */
export interface IndividualRel { fiscal: string; area: string; escopo: 'meus' | 'area'; naFila: number }
export interface ProducaoRel { area: string; atividade: string; unidade: string; torre: string | null; quantidade: number; quantidadeTexto: string; observacao: string | null }
export interface OcorrenciaRel { tipo: string; titulo: string; categoria: string; gravidade: string; gravidadeChave: string; status: string; area: string; prazo: string | null; responsavel: string | null }
export interface TransicaoRel { em: string; alvo: string; de: string; para: string; ator: string; justificativa: string | null }

export interface ModeloRdo {
  organizacao: string;
  obraCodigo: string;
  obraNome: string;
  numero: string;
  data: string;            // dd/mm/aaaa
  status: string;
  statusTexto: string;
  parcial: boolean;
  justificativa: string | null;
  versao: number;
  emitidoEm: string;
  areas: AreaRel[];
  historico: TransicaoRel[];
  producao?: ProducaoRel[];
  ocorrencias?: OcorrenciaRel[];
  config?: ConfigEfetiva;
  idioma?: string;
  condicoes?: CondicaoRel[];
  individual?: IndividualRel;
}

/** Aplica o modelo de relatório: áreas escolhidas (vazio = todas). */
export function aplicarConfig(m: ModeloRdo): ModeloRdo {
  const c = m.config ?? configEfetiva(null);
  const areas = c.areas ? m.areas.filter((a) => !a.chave || c.areas!.includes(a.chave)) : m.areas;
  const nomes = new Set(areas.map((a) => a.nome));
  return { ...m, config: c, areas,
    producao: (m.producao ?? []).filter((p) => !c.areas || nomes.has(p.area)),
    ocorrencias: (m.ocorrencias ?? []).filter((o) => !c.areas || nomes.has(o.area)) };
}

/** Produção agrupada por atividade: total e torres. */
export function resumoProducao(lista: ProducaoRel[]): { atividade: string; unidade: string; total: number; torres: string[] }[] {
  const mapa = new Map<string, { atividade: string; unidade: string; total: number; torres: string[] }>();
  for (const p of lista) {
    const k = `${p.atividade}|${p.unidade}`;
    const g = mapa.get(k) ?? { atividade: p.atividade, unidade: p.unidade, total: 0, torres: [] };
    g.total += p.quantidade;
    if (p.torre) g.torres.push(p.torre);
    mapa.set(k, g);
  }
  return [...mapa.values()];
}

export interface Textos { sim: string; nao: string; t: (chave: string, opcoes?: Record<string, unknown>) => string }

/** Linhas legíveis de um registro, na ordem do formulário. */
export function linhasDoRegistro(esquema: Esquema, dados: Record<string, unknown>, rotulo: (c: Campo) => string,
  tx: Textos, estruturas: { id: string; numero: string }[]): LinhaRel[] {
  return campos(esquema).filter((c) => !ehAnexo(c.tipo))
    .map((c) => ({ rotulo: rotulo(c), valor: valorTexto(c, dados[c.chave], tx.sim, tx.nao, estruturas) }))
    .filter((l) => l.valor !== '');
}

/** Progresso do RDO contando só as áreas com atividade no dia. */
export function progressoAreas<T extends { status: string; sem_ocorrencia?: boolean | null }>(areas: T[]) {
  const semAtividade = (a: T) => a.status === 'nao_iniciado' && !a.sem_ocorrencia;
  const com = areas.filter((a) => !semAtividade(a));
  return {
    comAtividade: com.length,
    aprovadas: com.filter((a) => a.status === 'aprovado').length,
    semAtividade: areas.length - com.length,
    pendentes: com.filter((a) => a.status !== 'aprovado'),
  };
}

const ICONE: Record<string, string> = { aprovado: '✅', pendente_validacao: '⏳', revisado: '🔎', em_preenchimento: '✏️', devolvido: '↩️', nao_iniciado: '⬜' };

/** Resumo em texto para WhatsApp (negrito com *asteriscos*). */
export function resumoWhatsApp(m: ModeloRdo, tx: Textos): string {
  const comAtividade = m.areas.filter((a) => !a.semAtividade);
  const aprovadas = comAtividade.filter((a) => a.status === 'aprovado').length;
  const semAtividade = m.areas.filter((a) => a.semAtividade).map((a) => a.nome);
  const linhas = [
    `*RDO ${m.numero}* - ${m.obraNome}`,
    `${tx.t('rel.data')}: ${m.data} - ${tx.t('rel.status')}: ${m.statusTexto}${m.parcial ? ` (${tx.t('rdo.parcial')})` : ''}`,
    `${tx.t('rel.areasAprovadas')}: ${aprovadas}/${comAtividade.length}`,
    '',
    ...comAtividade.map((a) => {
      const extra = a.semOcorrencia ? ` - ${tx.t('area.semOcorrencia')}` : a.registros.length ? ` - ${tx.t('rel.registrosN', { count: a.registros.length })}` : '';
      return `${ICONE[a.status] ?? '•'} ${a.nome}: ${a.statusTexto}${extra}`;
    }),
  ];
  const destaques = m.areas.flatMap((a) => a.registros.slice(0, 2).map((r) => `• ${a.nome}: ${r.linhas.slice(0, 3).map((l) => `${l.rotulo} ${l.valor}`).join('; ')}`));
  if (destaques.length) linhas.push('', `*${tx.t('rel.destaques')}*`, ...destaques.slice(0, 6));
  const c = m.config ?? configEfetiva(null);
  const prod = resumoProducao(m.producao ?? []);
  const fmt = (v: number) => v.toLocaleString(m.idioma ?? 'pt-BR', { maximumFractionDigits: 3 });
  if (c.secoes.producao && prod.length) {
    linhas.push('', `*${tx.t('prod.doDia')}*`, ...prod.map((p) => `• ${p.atividade}: ${p.torres.length ? `${p.torres.join(', ')} (${p.torres.length} ${p.unidade})` : `${fmt(p.total)} ${p.unidade}`}`));
  }
  const ocs = m.ocorrencias ?? [];
  if (c.secoes.ocorrencias && ocs.length) {
    linhas.push('', `*${tx.t('menu.ocorrencias')}*: ${ocs.length}`, ...ocs.slice(0, 5).map((o) => `• [${o.gravidade}] ${o.titulo} - ${o.status}`));
  }
  if (semAtividade.length) linhas.push('', `${tx.t('rel.semAtividade')}: ${semAtividade.join(', ')}`);
  const cond = m.condicoes ?? [];
  if (cond.length) linhas.push('', `*${tx.t('cond.titulo')}*`, ...cond.map((c) => `• ${c.area} (${c.fiscal}): ${textoCondicao(c, tx)}`));
  const pend = comAtividade.filter((a) => a.status !== 'aprovado').map((a) => a.nome);
  if (pend.length) linhas.push('', `*${tx.t('rel.pendencias')}*: ${pend.join(', ')}`);
  if (m.justificativa) linhas.push(`${tx.t('rdo.justificativa')}: ${m.justificativa}`);
  linhas.push('', `_${tx.t('rel.geradoPor')} ${m.emitidoEm}_`);
  return linhas.join('\n');
}

/** "Manhã: Bom - Tarde: Chuva - Praticável parcialmente - Efetivo: 12" */
export function textoCondicao(c: CondicaoRel, tx: Textos): string {
  return [c.manha && `${tx.t('cond.manha')}: ${c.manha}`, c.tarde && `${tx.t('cond.tarde')}: ${c.tarde}`, c.condicao,
    c.efetivo && `${tx.t('cond.efetivo')}: ${c.efetivo}`, c.observacao].filter(Boolean).join(' - ');
}

/**
 * Texto completo do relatório individual para WhatsApp: tudo o que o fiscal
 * lançou no dia, sem depender do andamento das outras áreas.
 */
export function resumoIndividual(m: ModeloRdo, tx: Textos): string {
  const ind = m.individual!;
  const a = m.areas[0];
  const c = m.config ?? configEfetiva(null);
  const fmt = (v: number) => v.toLocaleString(m.idioma ?? 'pt-BR', { maximumFractionDigits: 3 });
  const linhas = [
    `*${tx.t(ind.escopo === 'meus' ? 'ind.tituloMeu' : 'ind.tituloArea')} - ${ind.area}*`,
    `${m.obraCodigo} - ${m.obraNome}`,
    `${tx.t('rel.data')}: ${m.data}${m.numero ? ` - RDO ${m.numero}` : ''}`,
    `${tx.t('ind.fiscal')}: ${ind.fiscal}`,
    `${tx.t('rel.status')}: ${a?.statusTexto ?? '-'}`,
  ];
  const cond = m.condicoes ?? [];
  if (cond.length) {
    linhas.push('', `*${tx.t('cond.titulo')}*`);
    for (const x of cond) linhas.push(`${ind.escopo === 'area' ? `${x.fiscal}: ` : ''}${textoCondicao(x, tx)}`);
  }
  if (a?.semOcorrencia) linhas.push('', `${tx.t('area.semOcorrenciaDeclarada')}${a.observacao ? `: ${a.observacao}` : ''}`);
  const regs = a?.registros ?? [];
  if (regs.length) {
    linhas.push('', `*${tx.t('area.registros')}* (${regs.length})`);
    regs.forEach((r, i) => {
      linhas.push(`${i + 1}. ${r.formulario}${ind.escopo === 'area' ? ` - ${r.autor}` : ''}`);
      for (const l of r.linhas) linhas.push(`   ${l.rotulo}: ${l.valor}`);
      if (r.fotos.length) linhas.push(`   ${tx.t('rel.fotosN', { count: r.fotos.length })}`);
    });
  }
  const prod = resumoProducao(m.producao ?? []);
  if (c.secoes.producao && prod.length) {
    linhas.push('', `*${tx.t('prod.doDia')}*`, ...prod.map((p) => `• ${p.atividade}: ${p.torres.length ? `${p.torres.join(', ')} (${p.torres.length} ${p.unidade})` : `${fmt(p.total)} ${p.unidade}`}`));
  }
  const ocs = m.ocorrencias ?? [];
  if (c.secoes.ocorrencias && ocs.length) {
    linhas.push('', `*${tx.t('menu.ocorrencias')}* (${ocs.length})`,
      ...ocs.map((o) => `• [${o.gravidade}] ${o.tipo}: ${o.titulo} - ${o.status}${o.responsavel ? ` - ${o.responsavel}` : ''}${o.prazo ? ` - ${tx.t('oc.campo.prazo')} ${o.prazo}` : ''}`));
  }
  if (!regs.length && !prod.length && !ocs.length && !cond.length && !a?.semOcorrencia) linhas.push('', tx.t('ind.vazio'));
  if (ind.naFila > 0) linhas.push('', `_${tx.t('ind.naFila', { count: ind.naFila })}_`);
  linhas.push('', `_${tx.t('rel.geradoPor')} ${m.emitidoEm}_`);
  return linhas.join('\n');
}
