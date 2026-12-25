/** Situação do RDO para acompanhamento: o que pede ação aparece primeiro. */
import type { Rdo, RdoArea } from './dados';

export const SITUACOES_RDO = ['devolvido', 'pendente', 'enviado', 'aprovado'] as const;
export type SituacaoRdo = (typeof SITUACOES_RDO)[number];

/** devolvido: há área a corrigir; enviado: aguarda validação; aprovado: tudo o que teve lançamento foi aprovado; pendente: em preenchimento. */
export function situacaoRdo(rdo: Pick<Rdo, 'status'>, areas: Pick<RdoArea, 'status' | 'sem_ocorrencia'>[]): SituacaoRdo {
  if (rdo.status !== 'em_preenchimento') return 'aprovado';
  if (areas.some((a) => a.status === 'devolvido')) return 'devolvido';
  if (areas.some((a) => a.status === 'em_preenchimento')) return 'pendente';
  if (areas.some((a) => a.status === 'pendente_validacao' || a.status === 'revisado')) return 'enviado';
  return areas.some((a) => a.status === 'aprovado') ? 'aprovado' : 'pendente';
}
export const corSituacaoRdo = { devolvido: 'vermelho', pendente: 'azul', enviado: 'amarelo', aprovado: 'verde' } as const;
