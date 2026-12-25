/** Atividades, metas, lançamentos de produção e indicadores (previsto x realizado). */
import { ok, redeOuCache } from './dados';
import { supabase } from './supabase';
import type { ProducaoLocal } from '@/offline/db';

export interface Atividade { id: string; area_id: string; chave: string; nome_i18n: Record<string, string>; unidade: string; por_estrutura: boolean; ordem: number; ativa: boolean; grupo?: string | null; codigo?: string | null; catalogo?: string | null }

/** "11.4.2 LANÇAMENTO | CONDUTOR - Lançamento" quando a atividade tem item/grupo (catálogo de LT); senão só o nome. */
export function nomeAtividade(a: Pick<Atividade, 'codigo' | 'grupo'>, nome: string): string {
  return `${a.codigo ? `${a.codigo} ` : ''}${a.grupo ? `${a.grupo} - ` : ''}${nome}`;
}
export interface Meta { id: string; obra_id: string; atividade_id: string; quantidade_prevista: number; inicio: string | null; termino: string | null }
export interface ProducaoServidor { id: string; rdo_area_id: string; area_id: string; atividade_id: string; estrutura_id: string | null; quantidade: number; observacao: string | null; autor_id: string | null; criado_em: string }
export interface IndicadorAtividade {
  id: string; chave: string; nome_i18n: Record<string, string>; unidade: string; area_id: string; por_estrutura: boolean;
  inicio: string | null; termino: string | null; previsto: number | null; previsto_ate_data: number | null;
  realizado_total: number; realizado_periodo: number; aprovado_total: number;
}
export interface Indicadores { torres: number; atividades: IndicadorAtividade[]; serie: { data: string; atividade_id: string; quantidade: number }[] }

export const obterAtividades = (org: string) => redeOuCache<Atividade[]>(`atividades:${org}`, async () =>
  ok(await supabase.from('atividades').select('id,area_id,chave,nome_i18n,unidade,por_estrutura,ordem,ativa,grupo,codigo,catalogo')
    .eq('organizacao_id', org).is('excluido_em', null).order('ordem').order('chave')) as Atividade[]);

export const obterProducaoArea = (rdoArea: string) => redeOuCache<ProducaoServidor[]>(`producao:${rdoArea}`, async () =>
  ok(await supabase.from('producao').select('id,rdo_area_id,area_id,atividade_id,estrutura_id,quantidade,observacao,autor_id,criado_em')
    .eq('rdo_area_id', rdoArea).is('excluido_em', null).order('criado_em')) as ProducaoServidor[]);

/** Lançamentos do formato anterior ("Produção do dia") do RDO inteiro: seguem aparecendo na tela e nos relatórios. */
export const obterProducaoRdo = (rdo: string) => redeOuCache<ProducaoServidor[]>(`producao_rdo:${rdo}`, async () =>
  ok(await supabase.from('producao').select('id,rdo_area_id,area_id,atividade_id,estrutura_id,quantidade,observacao,autor_id,criado_em')
    .eq('rdo_id', rdo).is('excluido_em', null).order('criado_em')) as ProducaoServidor[]);

/** Torres já lançadas por atividade na obra (aviso antes de lançar de novo; o servidor confere). */
export const obterTorresLancadas = (obra: string) => redeOuCache<{ atividade_id: string; estrutura_id: string }[]>(`torres_lancadas:${obra}`, async () => {
  // v1.2: função do servidor (o fiscal não lê o lançamento dos colegas); banco antigo: leitura direta
  const r = await supabase.rpc('torres_lancadas', { p_obra: obra });
  if (!r.error) return r.data as { atividade_id: string; estrutura_id: string }[];
  if (!/PGRST202|42883/.test(String((r.error as { code?: string }).code))) throw r.error;
  return ok(await supabase.from('producao').select('atividade_id,estrutura_id').eq('obra_id', obra).is('excluido_em', null)
    .not('estrutura_id', 'is', null)) as { atividade_id: string; estrutura_id: string }[];
});

export const obterIndicadores = (obra: string, inicio: string, fim: string) => redeOuCache<Indicadores>(`indicadores:${obra}:${inicio}:${fim}`, async () => {
  const r = ok(await supabase.rpc('indicadores_producao', { p_obra: obra, p_inicio: inicio, p_fim: fim })) as Indicadores;
  const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return {
    torres: r.torres ?? 0,
    atividades: (r.atividades ?? []).map((a) => ({ ...a, previsto: n(a.previsto), previsto_ate_data: n(a.previsto_ate_data),
      realizado_total: Number(a.realizado_total), realizado_periodo: Number(a.realizado_periodo), aprovado_total: Number(a.aprovado_total) })),
    serie: (r.serie ?? []).map((s) => ({ ...s, quantidade: Number(s.quantidade) })),
  };
});

export interface LinhaProducao { id: string; atividade_id: string; estrutura_id: string | null; quantidade: number; observacao: string | null; local?: ProducaoLocal; autor_id?: string | null }

/** Lançamentos da área: o que está no aparelho e ainda não subiu prevalece sobre o servidor. */
export function mesclarProducao(locais: ProducaoLocal[], servidor: ProducaoServidor[]): LinhaProducao[] {
  const idsServidor = new Set(servidor.map((s) => s.id));
  const pendentes = new Map(locais.filter((l) => l.status !== 'sincronizado' || !idsServidor.has(l.id)).map((l) => [l.id, l]));
  const out: LinhaProducao[] = [];
  for (const s of servidor) {
    const l = pendentes.get(s.id);
    if (l?.excluir) continue;
    out.push(l ? { id: l.id, atividade_id: l.atividade_id, estrutura_id: l.estrutura_id, quantidade: l.quantidade ?? 1, observacao: l.observacao || null, local: l }
      : { id: s.id, atividade_id: s.atividade_id, estrutura_id: s.estrutura_id, quantidade: Number(s.quantidade), observacao: s.observacao, autor_id: s.autor_id });
    pendentes.delete(s.id);
  }
  for (const l of pendentes.values()) {
    if (l.excluir) continue;
    out.push({ id: l.id, atividade_id: l.atividade_id, estrutura_id: l.estrutura_id, quantidade: l.quantidade ?? 1, observacao: l.observacao || null, local: l });
  }
  return out;
}

/** Percentual inteiro, limitado a 0–999 (sem previsto: null). */
export function percentual(realizado: number, previsto: number | null): number | null {
  if (!previsto || previsto <= 0) return null;
  return Math.max(0, Math.min(999, Math.round((realizado / previsto) * 100)));
}

/** Situação do ritmo: adiantado, no ritmo ou atrasado em relação ao previsto até a data (±5 p.p.). */
export function ritmo(a: Pick<IndicadorAtividade, 'realizado_total' | 'previsto' | 'previsto_ate_data'>): 'adiantado' | 'no_ritmo' | 'atrasado' | null {
  if (a.previsto_ate_data === null || !a.previsto) return null;
  const dif = ((a.realizado_total - a.previsto_ate_data) / a.previsto) * 100;
  return dif > 5 ? 'adiantado' : dif < -5 ? 'atrasado' : 'no_ritmo';
}

export const fmtQtd = (v: number | null | undefined, idioma: string) =>
  v === null || v === undefined ? '-' : v.toLocaleString(idioma, { maximumFractionDigits: 3 });

/** CSV (; e BOM) para abrir no Excel. */
export function csvIndicadores(lista: IndicadorAtividade[], nome: (a: IndicadorAtividade) => string, cab: string[]): string {
  const esc = (v: unknown) => { const t = v === null || v === undefined ? '' : String(v).replace('.', ','); return /[;"\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const linhas = lista.map((a) => [nome(a), a.unidade, a.previsto, a.previsto_ate_data, a.realizado_total, a.aprovado_total, a.realizado_periodo, percentual(a.realizado_total, a.previsto)].map(esc).join(';'));
  return `\uFEFF${cab.join(';')}\n${linhas.join('\n')}\n`;
}
