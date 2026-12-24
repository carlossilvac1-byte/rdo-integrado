import type { StatusArea } from '@/lib/dados';

export const corStatusArea: Record<StatusArea, 'cinza' | 'azul' | 'amarelo' | 'verde' | 'vermelho'> = {
  nao_iniciado: 'cinza', em_preenchimento: 'azul', pendente_validacao: 'amarelo', revisado: 'azul', aprovado: 'verde', devolvido: 'vermelho',
};
export const corStatusRdo = { em_preenchimento: 'azul', consolidado: 'amarelo', fechado: 'verde' } as const;

/**
 * Área aceita lançamentos? (o servidor confere de novo)
 * v1.5: enquanto o RDO do dia estiver em preenchimento, sempre (outra torre, outra frente,
 * outro fiscal). Lançamento novo em área enviada ou aprovada a devolve para preenchimento.
 */
export const areaEditavel = (rdoStatus: string | undefined) =>
  rdoStatus === undefined || rdoStatus === 'em_preenchimento';

/** Área enviada que voltará para preenchimento se receber novo lançamento. */
export const voltaAoLancar = (areaStatus: StatusArea | undefined) =>
  areaStatus === 'pendente_validacao' || areaStatus === 'revisado' || areaStatus === 'aprovado';
