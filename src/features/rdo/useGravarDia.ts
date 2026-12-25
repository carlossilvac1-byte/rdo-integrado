import { useQueryClient } from '@tanstack/react-query';
import { gravarDia, type ValoresDia } from '@/lib/dia';
import { agendarSincronizacao } from './sincronizarAgora';
import type { RdoCompleto } from './useRdoCompleto';

/** Grava no aparelho os campos do dia e agenda o envio. */
export function useGravarDia(rc: RdoCompleto) {
  const qc = useQueryClient();
  return (campos: ValoresDia) => {
    if (!rc.org) return;
    void gravarDia({ org: rc.org, obra: rc.obraId, data: rc.data, revisao: rc.rdo?.dia_revisao ?? 0 }, campos).then(() => agendarSincronizacao(qc));
  };
}
