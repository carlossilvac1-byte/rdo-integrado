import type { StatusArea } from '@/lib/dados';

export const corStatusArea: Record<StatusArea, 'cinza' | 'azul' | 'amarelo' | 'verde' | 'vermelho'> = {
  nao_iniciado: 'cinza', em_preenchimento: 'azul', pendente_validacao: 'amarelo', revisado: 'azul', aprovado: 'verde', devolvido: 'vermelho',
};
export const corStatusRdo = { em_preenchimento: 'azul', consolidado: 'amarelo', fechado: 'verde' } as const;

/**
 * Área aceita lançamentos? (o servidor confere de novo)
 * v1.2: enviada e ainda não aprovada continua aceitando (vários fiscais na mesma área);
 * no fluxo automático, também a aprovada. O novo lançamento devolve a área para preenchimento.
 */
export const areaEditavel = (rdoStatus: string | undefined, areaStatus: StatusArea | undefined, modoFluxo?: string) =>
  (rdoStatus === undefined || rdoStatus === 'em_preenchimento')
  && (areaStatus === undefined || ['nao_iniciado', 'em_preenchimento', 'devolvido', 'pendente_validacao', 'revisado'].includes(areaStatus)
    || (areaStatus === 'aprovado' && modoFluxo === 'automatico'));

/** Área enviada que voltará para preenchimento se receber novo lançamento. */
export const voltaAoLancar = (areaStatus: StatusArea | undefined) =>
  areaStatus === 'pendente_validacao' || areaStatus === 'revisado' || areaStatus === 'aprovado';
