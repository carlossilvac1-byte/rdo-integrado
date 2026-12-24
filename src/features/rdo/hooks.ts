import { useQuery } from '@tanstack/react-query';
import { useLiveQuery } from 'dexie-react-hooks';
import { useAuth } from '@/features/auth/useAuth';
import { obterAreas, obterCondicoes, obterEstruturas, obterFormularios, obterObras, obterRdo, obterRegistrosServidor } from '@/lib/dados';
import { bancoLocal } from '@/offline/db';
import { obterFluxos } from '@/lib/fluxos';
import { obterAtividades, obterProducaoArea, obterTorresLancadas } from '@/lib/producao';

export function useCadastros() {
  const { orgAtual } = useAuth();
  const obras = useQuery({ queryKey: ['obras', orgAtual], queryFn: () => obterObras(orgAtual!), enabled: Boolean(orgAtual) });
  const areas = useQuery({ queryKey: ['areas', orgAtual], queryFn: () => obterAreas(orgAtual!), enabled: Boolean(orgAtual) });
  const formularios = useQuery({ queryKey: ['formularios', orgAtual], queryFn: () => obterFormularios(orgAtual!), enabled: Boolean(orgAtual) });
  return { org: orgAtual, obras, areas, formularios };
}

export function useEstruturas(obra: string | undefined) {
  return useQuery({ queryKey: ['estruturas', obra], queryFn: () => obterEstruturas(obra!), enabled: Boolean(obra) });
}

export function useRdoDia(obra: string | undefined, data: string | undefined) {
  return useQuery({ queryKey: ['rdo', obra, data], queryFn: () => obterRdo(obra!, data!), enabled: Boolean(obra && data) });
}

export function useRegistrosServidor(rdoArea: string | undefined) {
  return useQuery({ queryKey: ['registros', rdoArea], queryFn: () => obterRegistrosServidor(rdoArea!), enabled: Boolean(rdoArea) });
}

/** Registros e fotos locais (atualizam sozinhos quando a fila muda). */
export function useLocais(obra: string | undefined, data: string | undefined) {
  const registros = useLiveQuery(
    () => (obra && data ? bancoLocal.registros.where('[obra_id+data]').equals([obra, data]).toArray() : []), [obra, data], []);
  const fotos = useLiveQuery(() => bancoLocal.fotos.toArray(), [], []);
  return { registros, fotos };
}

// ------------------------------------------------------------------ v1.0
export function useAtividades() {
  const { orgAtual } = useAuth();
  return useQuery({ queryKey: ['atividades', orgAtual], queryFn: () => obterAtividades(orgAtual!), enabled: Boolean(orgAtual) });
}

export function useFluxos() {
  const { orgAtual } = useAuth();
  return useQuery({ queryKey: ['fluxos', orgAtual], queryFn: () => obterFluxos(orgAtual!), enabled: Boolean(orgAtual) });
}

export function useProducaoServidor(rdoArea: string | undefined) {
  return useQuery({ queryKey: ['producao', rdoArea], queryFn: () => obterProducaoArea(rdoArea!), enabled: Boolean(rdoArea) });
}

export function useTorresLancadas(obra: string | undefined) {
  return useQuery({ queryKey: ['torres_lancadas', obra], queryFn: () => obterTorresLancadas(obra!), enabled: Boolean(obra) });
}

export function useProducaoLocal(obra: string | undefined, data: string | undefined) {
  return useLiveQuery(() => (obra && data ? bancoLocal.producao.where('[obra_id+data]').equals([obra, data]).toArray() : []), [obra, data], []);
}

// ------------------------------------------------------------------ v1.2
export function useCondicoesServidor(obra: string | undefined, data: string | undefined) {
  return useQuery({ queryKey: ['condicoes', obra, data], queryFn: () => obterCondicoes(obra!, data!), enabled: Boolean(obra && data) });
}

export function useCondicoesLocais(obra: string | undefined, data: string | undefined) {
  return useLiveQuery(() => (obra && data ? bancoLocal.condicoes.where('[obra_id+data+area_id]').between([obra, data, ''], [obra, data, '\uffff']).toArray() : []), [obra, data], []);
}
