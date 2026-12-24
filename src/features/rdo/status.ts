import type { StatusArea } from '@/lib/dados';

export const corStatusArea: Record<StatusArea, 'cinza' | 'azul' | 'amarelo' | 'verde' | 'vermelho'> = {
  nao_iniciado: 'cinza', em_preenchimento: 'azul', pendente_validacao: 'amarelo', revisado: 'azul', aprovado: 'verde', devolvido: 'vermelho',
};
export const corStatusRdo = { em_preenchimento: 'azul', consolidado: 'amarelo', fechado: 'verde' } as const;

/** Área editável pelo técnico? (o servidor confere de novo) */
export const areaEditavel = (rdoStatus: string | undefined, areaStatus: StatusArea | undefined) =>
  (rdoStatus === undefined || rdoStatus === 'em_preenchimento') && (areaStatus === undefined || ['nao_iniciado', 'em_preenchimento', 'devolvido'].includes(areaStatus));
