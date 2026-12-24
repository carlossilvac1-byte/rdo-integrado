import { useQuery } from '@tanstack/react-query';
import { useLiveQuery } from 'dexie-react-hooks';
import { useAuth } from '@/features/auth/useAuth';
import { listarOcorrencias, mesclarOcorrencias, obterDetalheOcorrencia, pessoasDaObra } from '@/lib/ocorrencias';
import { bancoLocal } from '@/offline/db';

/** Lista da organização: servidor + o que está no aparelho. */
export function useOcorrencias() {
  const { orgAtual } = useAuth();
  const servidor = useQuery({ queryKey: ['ocorrencias', orgAtual], queryFn: () => listarOcorrencias(orgAtual!), enabled: Boolean(orgAtual) });
  const locais = useLiveQuery(() => (orgAtual ? bancoLocal.ocorrencias.where('org').equals(orgAtual).toArray() : []), [orgAtual], []);
  return { carregando: servidor.isLoading, erro: servidor.error, servidor: servidor.data ?? [], locais, lista: mesclarOcorrencias(locais, servidor.data ?? []) };
}

export function useDetalheOcorrencia(id: string | undefined, existe: boolean) {
  return useQuery({ queryKey: ['ocorrencia', id], queryFn: () => obterDetalheOcorrencia(id!), enabled: Boolean(id && existe) });
}

export function usePessoasDaObra(obra: string | undefined) {
  return useQuery({ queryKey: ['pessoas', obra], queryFn: () => pessoasDaObra(obra!), enabled: Boolean(obra) });
}

export function useFotosOcorrencia(id: string | undefined) {
  return useLiveQuery(() => (id ? bancoLocal.fotos.where('registro_id').equals(id).filter((f) => f.alvo === 'ocorrencia').toArray() : []), [id], []);
}
