/** Modelo de dados do relatório (independente de PDF ou WhatsApp). */
import type { Campo, Esquema } from '@/lib/esquema';
import { campos, ehAnexo } from '@/lib/esquema';
import { valorTexto } from '@/lib/valores';
import { configEfetiva, type ConfigEfetiva } from './config';

export interface LinhaRel { rotulo: string; valor: string }
export interface FotoRel { path: string; legenda: string; mime: string }
export interface RegistroRel { formulario: string; versao: number; autor: string; linhas: LinhaRel[]; fotos: FotoRel[] }
export interface AreaRel { chave?: string; nome: string; status: string; statusTexto: string; semOcorrencia: boolean; observacao: string | null; motivoDevolucao: string | null; registros: RegistroRel[] }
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

const ICONE: Record<string, string> = { aprovado: '✅', pendente_validacao: '⏳', revisado: '🔎', em_preenchimento: '✏️', devolvido: '↩️', nao_iniciado: '⬜' };

/** Resumo em texto para WhatsApp (negrito com *asteriscos*). */
export function resumoWhatsApp(m: ModeloRdo, tx: Textos): string {
  const aprovadas = m.areas.filter((a) => a.status === 'aprovado').length;
  const linhas = [
    `*RDO ${m.numero}* - ${m.obraNome}`,
    `${tx.t('rel.data')}: ${m.data} - ${tx.t('rel.status')}: ${m.statusTexto}${m.parcial ? ` (${tx.t('rdo.parcial')})` : ''}`,
    `${tx.t('rel.areasAprovadas')}: ${aprovadas}/${m.areas.length}`,
    '',
    ...m.areas.map((a) => {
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
  const pend = m.areas.filter((a) => a.status !== 'aprovado').map((a) => a.nome);
  if (pend.length) linhas.push('', `*${tx.t('rel.pendencias')}*: ${pend.join(', ')}`);
  if (m.justificativa) linhas.push(`${tx.t('rdo.justificativa')}: ${m.justificativa}`);
  linhas.push('', `_${tx.t('rel.geradoPor')} ${m.emitidoEm}_`);
  return linhas.join('\n');
}
