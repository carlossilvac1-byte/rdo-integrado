import { useQuery } from '@tanstack/react-query';
import { useLiveQuery } from 'dexie-react-hooks';
import { useAuth } from '@/features/auth/useAuth';
import { obterAreas, obterEstruturas, obterFormularios, obterObras, obterRdo, obterRegistrosServidor } from '@/lib/dados';
import { bancoLocal } from '@/offline/db';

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
