/** Modelo de dados do relatório (independente de PDF ou WhatsApp). */
import type { Campo, Esquema } from '@/lib/esquema';
import { campos, ehAnexo } from '@/lib/esquema';
import { valorTexto } from '@/lib/valores';
import type { LinhaEfetivo } from '@/offline/db';
import { configEfetiva, type ConfigEfetiva } from './config';

export interface LinhaRel { rotulo: string; valor: string; chave?: string; tipo?: string; itens?: string[] }
export interface FotoRel { path: string; legenda: string; mime: string }
export interface RegistroRel { id?: string; formulario: string; versao: number; autor: string; linhas: LinhaRel[]; fotos: FotoRel[]; situacao?: string; documentos?: number }
export interface AreaRel { chave?: string; nome: string; status: string; statusTexto: string; semOcorrencia: boolean; observacao: string | null; motivoDevolucao: string | null; registros: RegistroRel[]; semAtividade?: boolean; ocorrencias?: EstadoOcorrencias }
/** Silêncio não é declaração: "nao_informado" nunca vira "nenhuma". */
export type EstadoOcorrencias = 'ha' | 'nenhuma' | 'nao_informado'
/** Condições do dia informadas por um fiscal (textos já traduzidos). */
export interface CondicaoRel { area: string; fiscal: string; manha: string; tarde: string; condicao: string; efetivo: string; observacao: string | null; pluviometria?: string }
/** Relatório de um fiscal (ou da área), gerado no aparelho sem depender das outras áreas. */
export interface IndividualRel { fiscal: string; area: string; escopo: 'meus' | 'area'; naFila: number }
/** Linha da tabela "Atividades executadas" (item do catálogo ou atividade livre). */
export interface LinhaAtividade { codigo: string; grupo: string; nome: string; unidade: string; quantidade: string; planejada: string; descricao: string }
export interface BlocoRel { nome: string; atividades: LinhaAtividade[]; contratada: string | null; contratante: string | null }
export interface AprovacaoRel { area: string; situacao: string; enviado: string; aprovado: string }
export interface ImpedimentosRel { linhas: { rotulo: string; torres: number }[]; total: number }
/** Dados de cabeçalho do documento (contrato da obra e clima do dia), como no RDO da construtora. */
export interface DadosDoc {
  contrato?: string | null; cliente?: string | null; dataOs?: string | null; inicio?: string | null; termino?: string | null;
  duracao?: string; horario?: string | null; diaSemana?: string;
  clima?: { manha: 'bom' | 'parcial' | 'chuva' | null; tarde: 'bom' | 'parcial' | 'chuva' | null; pluviometria: string };
}
export interface ProducaoRel { area: string; atividade: string; unidade: string; torre: string | null; quantidade: number; quantidadeTexto: string; observacao: string | null }
export interface OcorrenciaRel { descricao?: string | null; local?: string; fotos?: FotoRel[]; tipo: string; titulo: string; categoria: string; gravidade: string; gravidadeChave: string; status: string; area: string; prazo: string | null; responsavel: string | null }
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
  doc?: DadosDoc;
  /** Lista única do dia; null = não informado. */
  efetivo?: LinhaEfetivo[] | null;
  blocos?: BlocoRel[];
  impedimentos?: ImpedimentosRel | null;
  aprovacoes?: AprovacaoRel[];
  condicaoTrabalho?: string | null;
  observacoesGerais?: string | null;
  logos?: { esquerda: string | null; direita: string | null };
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
    .map((c) => {
      const v = dados[c.chave];
      return { rotulo: rotulo(c), valor: valorTexto(c, v, tx.sim, tx.nao, estruturas), chave: c.chave, tipo: c.tipo,
        ...(c.tipo === 'selecao_multipla' && Array.isArray(v) ? { itens: v.map(String) } : {}) };
    })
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
      const extra = a.semOcorrencia ? ` - ${tx.t('fin.semAtividadeDeclarada')}` : a.registros.length ? ` - ${tx.t('rel.registrosN', { count: a.registros.length })}` : '';
      return `${ICONE[a.status] ?? '•'} ${a.nome}: ${a.statusTexto}${extra}`;
    }),
  ];
  const destaques = m.areas.flatMap((a) => a.registros.slice(0, 2).map((r) => `• ${a.nome}: ${r.linhas.slice(0, 3).map((l) => `${l.rotulo} ${l.valor}`).join('; ')}`));
  if (destaques.length) linhas.push('', `*${tx.t('rel.destaques')}*`, ...destaques.slice(0, 6));
  const c = m.config ?? configEfetiva(null);
  const prod = resumoProducao(m.producao ?? []);
  const fmt = (v: number) => v.toLocaleString(m.idioma ?? 'pt-BR', { maximumFractionDigits: 3 });
  if (c.secoes.atividades && prod.length) {
    linhas.push('', `*${tx.t('prod.doDia')}*`, ...prod.map((p) => `• ${p.atividade}: ${p.torres.length ? `${p.torres.join(', ')} (${p.torres.length} ${p.unidade})` : `${fmt(p.total)} ${p.unidade}`}`));
  }
  const ocs = m.ocorrencias ?? [];
  if (c.secoes.ocorrencias && ocs.length) {
    linhas.push('', `*${tx.t('menu.ocorrencias')}*: ${ocs.length}`, ...ocs.slice(0, 5).map((o) => `• [${o.gravidade}] ${o.titulo} - ${o.status}`));
  }
  const semOc = m.areas.filter((a) => a.ocorrencias === 'nenhuma').map((a) => a.nome);
  if (semOc.length) linhas.push('', `${tx.t('doc.semOcorrencia')}: ${semOc.join(', ')}`);
  if (semAtividade.length) linhas.push('', `${tx.t('dia.naoInformado')}: ${semAtividade.join(', ')}`);
  const cond = m.condicoes ?? [];
  if (cond.length) linhas.push('', `*${tx.t('cond.titulo')}*`, ...cond.map((c) => `• ${textoCondicao(c, tx)}`));
  const pend = comAtividade.filter((a) => a.status !== 'aprovado').map((a) => a.nome);
  if (pend.length) linhas.push('', `*${tx.t('rel.pendencias')}*: ${pend.join(', ')}`);
  if (m.justificativa) linhas.push(`${tx.t('rdo.justificativa')}: ${m.justificativa}`);
  linhas.push('', `_${tx.t('rel.geradoPor')} ${m.emitidoEm}_`);
  return linhas.join('\n');
}

/** "Manhã: Bom - Tarde: Chuva - Praticável parcialmente - Efetivo: 12" */
export function textoCondicao(c: CondicaoRel, tx: Textos): string {
  return [c.manha && `${tx.t('cond.manha')}: ${c.manha}`, c.tarde && `${tx.t('cond.tarde')}: ${c.tarde}`, c.condicao,
    c.efetivo && `${tx.t('cond.efetivo')}: ${c.efetivo}`, c.pluviometria && `${tx.t('cond.pluviometria')}: ${c.pluviometria}`, c.observacao].filter(Boolean).join(' - ');
}

/** Texto do relatório individual para WhatsApp, no formato de informativo usado nos grupos de obra. */
export function resumoIndividual(m: ModeloRdo, tx: Textos): string {
  return informativoDia(m, tx);
}

// ------------------------------------------------------------------ informativo de campo (v1.3)
const EMOJI_AREA: Record<string, string> = { sso: '🔵', engenharia: '🏗️', meio_ambiente: '🌱', infraestrutura: '🏠', qualidade: '✅', logistica: '🚚' };

/** "SSO", "MEIO AMBIENTE"... (chave da área, curta como nos grupos). */
export function rotuloArea(chave: string | undefined, nome: string): string {
  return (chave ? chave.replace(/_/g, ' ') : nome).toUpperCase();
}

/** Rótulo sem a explicação entre parênteses; unidade curta vira sufixo do número ("Avanço (%)" -> 85%). */
function rotuloCurto(l: LinhaRel): { rotulo: string; valor: string } {
  const m = /^(.*?)\s*\(([^)]*)\)\s*$/.exec(l.rotulo);
  if (!m) return { rotulo: l.rotulo, valor: l.valor };
  const unidade = m[2]!.trim();
  const valor = l.tipo === 'numero' && unidade.length <= 4 ? `${l.valor}${unidade === '%' ? '' : ' '}${unidade}` : l.valor;
  return { rotulo: m[1]!.trim(), valor };
}

const ehLocal = (l: LinhaRel) => l.tipo === 'estrutura' || l.chave === 'local' || l.chave === 'localizacao';

/** Corpo de um registro: local e campos, com checklist em ✅ e listas em •. */
export function corpoInformativo(r: RegistroRel, tx: Textos): string[] {
  const out: string[] = [];
  const local = r.linhas.filter(ehLocal).map((l) => l.valor).filter(Boolean);
  if (local.length) out.push(`📌*${tx.t('inf.local')}:* ${local.join(' - ')}`);
  for (const l of r.linhas.filter((x) => !ehLocal(x))) {
    const curto = rotuloCurto(l);
    const valor = curto.valor;
    const rotulo = curto.rotulo.replace(/:$/, '');
    const dp = rotulo.endsWith('?') ? '' : ':';   // "Houve desvio? Não", sem "?:"
    if (l.itens?.length) { out.push('', `🎯*${rotulo}${dp}*`, ...l.itens.map((i) => `✅ ${i}`), ''); continue; }
    const linhas = valor.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
    const icone = /^(lider|equipe|encarregado|responsavel)/.test(l.chave ?? '') ? '👷 ' : '';
    if (linhas.length > 1) out.push(`${icone}*${rotulo}${dp}*`, ...linhas.map((x) => (/^[•*-]/.test(x) ? `• ${x.replace(/^[•*-]\s*/, '')}` : `• ${x}`)));
    else out.push(`${icone}*${rotulo}${dp}* ${valor}`);
  }
  while (out.at(-1) === '') out.pop();
  return out.filter((x, i, a) => !(x === '' && a[i - 1] === ''));
}

/** Um registro como mensagem própria (com as fotos dele), igual ao que o fiscal manda no grupo. */
export function informativoRegistro(m: ModeloRdo, r: RegistroRel, tx: Textos): string {
  const a = m.areas[0]!;
  const em = EMOJI_AREA[a.chave ?? ''] ?? '🔵';
  return [
    `${em}*${tx.t('inf.informativo')} ${rotuloArea(a.chave, a.nome)}*${em}`, '',
    `*${m.obraCodigo} - ${m.obraNome}*`,
    ...corpoInformativo(r, tx), '',
    `📆 *${tx.t('rel.data')}:* ${m.data}`,
    `👤 *${tx.t('ind.fiscal')}:* ${m.individual?.escopo === 'area' ? r.autor : m.individual?.fiscal ?? r.autor}`,
  ].join('\n');
}

/** Relatório do dia do fiscal: cabeçalho, condições, cada registro, produção e ocorrências. */
export function informativoDia(m: ModeloRdo, tx: Textos): string {
  const ind = m.individual!;
  const a = m.areas[0];
  const c = m.config ?? configEfetiva(null);
  const em = EMOJI_AREA[a?.chave ?? ''] ?? '🔵';
  const fmt = (v: number) => v.toLocaleString(m.idioma ?? 'pt-BR', { maximumFractionDigits: 3 });
  const L: string[] = [
    `${em}*${tx.t('inf.informativo')} ${rotuloArea(a?.chave, ind.area)}*${em}`, '',
    `*${m.obraCodigo} - ${m.obraNome}*`,
    `📆 *${tx.t('rel.data')}:* ${m.data}${m.numero ? ` - RDO ${m.numero}` : ''}`,
  ];
  for (const x of m.condicoes ?? []) L.push(`🌤️ *${tx.t('cond.titulo')}:* ${textoCondicao(x, tx)}`);
  if (a?.semOcorrencia) L.push('', `${tx.t('fin.semAtividadeDeclarada')}${a.observacao ? `: ${a.observacao}` : ''}`);
  const regs = a?.registros ?? [];
  regs.forEach((r, i) => {
    L.push('', regs.length > 1 ? `*${i + 1}) ${r.formulario}*` : `*${r.formulario}*`);
    L.push(...corpoInformativo(r, tx));
    if (ind.escopo === 'area') L.push(`👤 ${r.autor}`);
  });
  const prod = resumoProducao(m.producao ?? []);
  if (c.secoes.atividades && prod.length) {
    L.push('', `🏗️ *${tx.t('prod.doDia')}*`, ...prod.map((p) => `• ${p.atividade}: ${p.torres.length ? `${p.torres.join(', ')} (${p.torres.length} ${p.unidade})` : `${fmt(p.total)} ${p.unidade}`}`));
  }
  const ocs = m.ocorrencias ?? [];
  if (c.secoes.ocorrencias && ocs.length) {
    L.push('', `⚠️ *${tx.t('menu.ocorrencias')}*`,
      ...ocs.map((o) => `• [${o.gravidade}] ${o.tipo}: ${o.titulo} - ${o.status}${o.responsavel ? ` - ${o.responsavel}` : ''}${o.prazo ? ` - ${tx.t('oc.campo.prazo')} ${o.prazo}` : ''}`));
  }
  if (a?.ocorrencias === 'nenhuma') L.push('', `✅ ${tx.t('dia.naoHouve')}`);
  if (!regs.length && !prod.length && !ocs.length && !(m.condicoes ?? []).length && !a?.semOcorrencia) L.push('', tx.t('ind.vazio'));
  L.push('', `👤 *${tx.t('ind.fiscal')}:* ${ind.escopo === 'meus' ? ind.fiscal : tx.t('ind.todosFiscais')}`);
  return L.join('\n');
}
