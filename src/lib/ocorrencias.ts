/** Ocorrências e Pendências: leitura, mescla com o aparelho, urgência, indicadores e CSV. */
import { ok, redeOuCache } from './dados';
import { supabase } from './supabase';
import type { OcorrenciaDados, OcorrenciaLocal } from '@/offline/db';

export const CATEGORIAS = ['seguranca', 'meio_ambiente', 'qualidade', 'material', 'equipamento', 'clima', 'interferencia', 'projeto', 'outra'] as const;
export const GRAVIDADES = ['baixa', 'media', 'alta', 'critica'] as const;
export const STATUS_OC = ['aberta', 'em_andamento', 'concluida', 'cancelada'] as const;

export interface OcorrenciaServidor extends OcorrenciaDados {
  id: string; organizacao_id: string; obra_id: string; area_id: string; rdo_id: string | null;
  revisao: number; autor_id: string | null; criado_em: string; atualizado_em: string;
}
export interface Ocorrencia extends OcorrenciaServidor { local?: OcorrenciaLocal }
export interface AnexoOc { id: string; ocorrencia_id: string; fase: string; storage_path: string; mime: string; bytes: number; criado_em: string }
export interface EventoOc { id: number; tipo: string; de: string | null; para: string | null; texto: string | null; ator_id: string | null; em: string }
export interface Pessoa { id: string; nome: string }

const CAMPOS = 'impedimento,torres_afetadas,frente,id,organizacao_id,obra_id,area_id,rdo_id,estrutura_id,tipo,categoria,gravidade,titulo,descricao,data_ocorrencia,responsavel_id,responsavel_nome,prazo,status,retorno,concluida_em,motivo_cancelamento,revisao,autor_id,criado_em,atualizado_em';

export const listarOcorrencias = (org: string) => redeOuCache<OcorrenciaServidor[]>(`ocorrencias:${org}`, async () =>
  ok(await supabase.from('ocorrencias').select(CAMPOS).eq('organizacao_id', org).is('excluido_em', null)
    .order('data_ocorrencia', { ascending: false }).limit(1000)) as OcorrenciaServidor[]);

export const obterDetalheOcorrencia = (id: string) => redeOuCache<{ anexos: AnexoOc[]; eventos: EventoOc[]; pessoas: Pessoa[] }>(`ocorrencia:${id}`, async () => {
  const [anexos, eventos, pessoas] = await Promise.all([
    supabase.from('ocorrencia_anexos').select('id,ocorrencia_id,fase,storage_path,mime,bytes,criado_em').eq('ocorrencia_id', id).is('excluido_em', null).order('criado_em').then(ok),
    supabase.from('ocorrencia_eventos').select('id,tipo,de,para,texto,ator_id,em').eq('ocorrencia_id', id).order('em').then(ok),
    supabase.rpc('pessoas_da_ocorrencia', { p_id: id }).then(ok),
  ]);
  return { anexos: anexos as AnexoOc[], eventos: eventos as EventoOc[], pessoas: pessoas as Pessoa[] };
});

export const pessoasDaObra = (obra: string) => redeOuCache<Pessoa[]>(`pessoas:${obra}`, async () =>
  ok(await supabase.rpc('pessoas_da_obra', { p_obra: obra })) as Pessoa[]);

/** Junta o servidor com o que está no aparelho (o que não subiu prevalece). */
export function mesclarOcorrencias(locais: OcorrenciaLocal[], servidor: OcorrenciaServidor[]): Ocorrencia[] {
  const idsServidor = new Set(servidor.map((s) => s.id));
  const pendentes = new Map(locais.filter((l) => l.status !== 'sincronizado' || !idsServidor.has(l.id)).map((l) => [l.id, l]));
  const out: Ocorrencia[] = servidor.map((s) => {
    const l = pendentes.get(s.id);
    pendentes.delete(s.id);
    return l ? { ...s, ...l.dados, area_id: l.area_id, local: l } : s;
  });
  for (const l of pendentes.values()) {
    out.push({ ...l.dados, id: l.id, organizacao_id: l.org, obra_id: l.obra_id, area_id: l.area_id, rdo_id: null, revisao: l.revisao,
      autor_id: null, criado_em: new Date(l.criado_em).toISOString(), atualizado_em: new Date(l.atualizado_em).toISOString(), local: l });
  }
  return out;
}

export const emAberto = (o: Pick<OcorrenciaDados, 'status'>) => o.status === 'aberta' || o.status === 'em_andamento';
export const vencida = (o: Pick<OcorrenciaDados, 'status' | 'prazo'>, hoje: string) => emAberto(o) && Boolean(o.prazo) && o.prazo! < hoje;

const PESO_GRAV: Record<string, number> = { critica: 0, alta: 1, media: 2, baixa: 3 };

/** Ordem de urgência: vencidas, depois em aberto por gravidade e prazo; encerradas por último (mais recentes primeiro). */
export function ordenarPorUrgencia<T extends Pick<OcorrenciaDados, 'status' | 'prazo' | 'gravidade' | 'data_ocorrencia'>>(lista: T[], hoje: string): T[] {
  const grupo = (o: T) => (vencida(o, hoje) ? 0 : emAberto(o) ? 1 : 2);
  return [...lista].sort((a, b) => {
    const g = grupo(a) - grupo(b);
    if (g) return g;
    if (grupo(a) === 2) return b.data_ocorrencia.localeCompare(a.data_ocorrencia);
    const gr = (PESO_GRAV[a.gravidade] ?? 9) - (PESO_GRAV[b.gravidade] ?? 9);
    if (gr) return gr;
    return (a.prazo ?? '9999').localeCompare(b.prazo ?? '9999');
  });
}

/** Indicadores em pares: em aberto | concluídas, vencidas | % concluídas no prazo. */
export function indicadoresOcorrencias(lista: Pick<OcorrenciaDados, 'status' | 'prazo' | 'concluida_em'>[], hoje: string) {
  const concluidas = lista.filter((o) => o.status === 'concluida');
  const comPrazo = concluidas.filter((o) => o.prazo && o.concluida_em);
  const noPrazo = comPrazo.filter((o) => o.concluida_em! <= o.prazo!).length;
  return {
    abertas: lista.filter((o) => o.status === 'aberta').length,
    emAndamento: lista.filter((o) => o.status === 'em_andamento').length,
    concluidas: concluidas.length,
    canceladas: lista.filter((o) => o.status === 'cancelada').length,
    vencidas: lista.filter((o) => vencida(o, hoje)).length,
    noPrazoPct: comPrazo.length ? Math.round((noPrazo / comPrazo.length) * 100) : null,
  };
}

/** CSV (; e BOM UTF-8) para Excel. */
export function csvOcorrencias(lista: Ocorrencia[], col: (o: Ocorrencia) => (string | number | null)[], cab: string[]): string {
  const esc = (v: unknown) => { const t = v === null || v === undefined ? '' : String(v); return /[;"\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  return `\uFEFF${cab.map(esc).join(';')}\n${lista.map((o) => col(o).map(esc).join(';')).join('\n')}\n`;
}

export function novaOcorrencia(hoje: string): OcorrenciaDados {
  return { tipo: 'ocorrencia', categoria: 'outra', gravidade: 'media', titulo: '', descricao: null, data_ocorrencia: hoje, estrutura_id: null,
    responsavel_id: null, responsavel_nome: null, prazo: null, status: 'aberta', retorno: null, concluida_em: null, motivo_cancelamento: null,
    impedimento: null, torres_afetadas: null, frente: null };
}

/** Conferência no aparelho antes de gravar (o servidor confere de novo). Devolve chaves i18n de erro. */
export function validarOcorrencia(d: OcorrenciaDados, hoje: string, fotosConclusao: number): string[] {
  const e: string[] = [];
  if (d.titulo.trim().length < 3) e.push('oc.erro.titulo');
  if (d.tipo === 'impedimento' && !d.impedimento) e.push('oc.erro.impedimento');
  if (d.data_ocorrencia > hoje) e.push('oc.erro.dataFutura');
  if (d.prazo && d.prazo < d.data_ocorrencia) e.push('oc.erro.prazo');
  if (d.status === 'concluida') {
    if (!d.retorno?.trim()) e.push('oc.erro.retorno');
    if (!d.concluida_em || d.concluida_em > hoje || d.concluida_em < d.data_ocorrencia) e.push('oc.erro.dataConclusao');
    if (fotosConclusao < 1) e.push('oc.erro.fotoConclusao');
  }
  if (d.status === 'cancelada' && !d.motivo_cancelamento?.trim()) e.push('oc.erro.motivo');
  return e;
}

/** O que a pessoa pode fazer na ocorrência (espelho das regras de salvar_ocorrencia). */
export function permissoesOcorrencia(p: { novo: boolean; status: OcorrenciaDados['status']; ehAutor: boolean; ehResponsavel: boolean; preencher: boolean; revisar: boolean; aprovar: boolean }) {
  const encerrada = p.status === 'concluida' || p.status === 'cancelada';
  if (p.novo) return { conteudo: p.preencher, designar: p.revisar, tratar: p.preencher, cancelar: false, reabrir: false, fotos: p.preencher };
  return {
    conteudo: !encerrada && (p.revisar || (p.ehAutor && p.preencher && p.status === 'aberta')),
    designar: !encerrada && p.revisar,
    tratar: !encerrada && (p.revisar || p.ehResponsavel || (p.ehAutor && p.preencher)),
    cancelar: !encerrada && p.aprovar,
    reabrir: encerrada && p.revisar,
    fotos: p.preencher || p.revisar || p.ehResponsavel,
  };
}

/** Campos que mudaram em relação à versão do servidor (só eles sobem). */
export function camposAlterados(novo: OcorrenciaDados, base: Partial<OcorrenciaDados> | null): (keyof OcorrenciaDados)[] {
  const chaves = Object.keys(novo) as (keyof OcorrenciaDados)[];
  if (!base) return chaves;
  return chaves.filter((k) => (novo[k] ?? null) !== (base[k] ?? null));
}
