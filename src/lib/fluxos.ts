/** Fluxos de aprovação por área (espelho para a tela; o servidor decide). */
import { ok, redeOuCache, type StatusArea } from './dados';
import { supabase } from './supabase';

export type ModoFluxo = 'automatico' | 'aprovacao' | 'dupla';
export interface Fluxo { id: string; area_id: string; obra_id: string | null; modo: ModoFluxo; prazo_envio: string | null; exige_observacao_sem_ocorrencia: boolean }

export const obterFluxos = (org: string) => redeOuCache<Fluxo[]>(`fluxos:${org}`, async () =>
  ok(await supabase.from('fluxos_area').select('id,area_id,obra_id,modo,prazo_envio,exige_observacao_sem_ocorrencia')
    .eq('organizacao_id', org).is('excluido_em', null)) as Fluxo[]);

export const FLUXO_PADRAO: Omit<Fluxo, 'id' | 'area_id' | 'obra_id'> = { modo: 'aprovacao', prazo_envio: null, exige_observacao_sem_ocorrencia: false };

/** Regra da obra vence a da organização; sem regra, aprovação simples. */
export function fluxoVigente(fluxos: Fluxo[], obra: string, area: string): Omit<Fluxo, 'id' | 'area_id' | 'obra_id'> {
  return fluxos.find((f) => f.area_id === area && f.obra_id === obra) ?? fluxos.find((f) => f.area_id === area && f.obra_id === null) ?? FLUXO_PADRAO;
}

/** Área do dia ainda não enviada depois do horário limite? (só vale para o RDO de hoje) */
export function envioAtrasado(prazo: string | null, status: StatusArea | undefined, data: string, hoje: string, agora: Date): boolean {
  if (!prazo || data !== hoje) return false;
  if (status && !['nao_iniciado', 'em_preenchimento', 'devolvido'].includes(status)) return false;
  const [h = 0, m = 0] = prazo.split(':').map(Number);
  return agora.getHours() * 60 + agora.getMinutes() > h * 60 + m;
}
