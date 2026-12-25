/** Tudo o que a tela única do RDO precisa: servidor (ou cópia no aparelho) + o que ainda não subiu. */
import { useQuery } from '@tanstack/react-query';
import { useLiveQuery } from 'dexie-react-hooks';
import { useAuth } from '@/features/auth/useAuth';
import { useOcorrencias } from '@/features/ocorrencias/hooks';
import { obterEfetivo, obterRegistrosRdo, obterTrechos } from '@/lib/dados';
import { chaveDia, mesclarDia, mesclarEfetivo, mesclarRegistros } from '@/lib/dia';
import { podeNaArea, podeVerGeral } from '@/lib/permissions';
import { mesclarProducao, obterProducaoRdo } from '@/lib/producao';
import { configEfetiva, modeloVigente, obterModelos } from '@/features/relatorios/config';
import { bancoLocal } from '@/offline/db';
import { useAtividades, useCadastros, useEstruturas, useFluxos, useProducaoLocal, useRdoDia } from './hooks';

export function useRdoCompleto(obraId: string, data: string) {
  const { contexto, orgAtual } = useAuth();
  const cad = useCadastros();
  const rdoQ = useRdoDia(obraId, data);
  const rdo = rdoQ.data?.rdo ?? null;
  const rdoAreas = rdoQ.data?.areas ?? [];
  const chave = chaveDia(obraId, data);
  const regQ = useQuery({ queryKey: ['registros_rdo', rdo?.id], queryFn: () => obterRegistrosRdo(rdo!.id), enabled: Boolean(rdo) });
  const prodQ = useQuery({ queryKey: ['producao_rdo', rdo?.id], queryFn: () => obterProducaoRdo(rdo!.id), enabled: Boolean(rdo) });
  const efQ = useQuery({ queryKey: ['efetivo', obraId, data], queryFn: () => obterEfetivo(obraId, data) });
  const trechos = useQuery({ queryKey: ['trechos', obraId], queryFn: () => obterTrechos(obraId) });
  const estruturas = useEstruturas(obraId);
  const atividades = useAtividades();
  const fluxos = useFluxos();
  const oc = useOcorrencias();
  const modelos = useQuery({ queryKey: ['modelos', orgAtual], queryFn: () => obterModelos(orgAtual!), enabled: Boolean(orgAtual) });
  const locais = useLiveQuery(() => bancoLocal.registros.where('[obra_id+data]').equals([obraId, data]).toArray(), [obraId, data], []);
  const fotos = useLiveQuery(() => bancoLocal.fotos.filter((f) => f.obra_id === obraId).toArray(), [obraId], []);
  const diaLocal = useLiveQuery(() => bancoLocal.dia.get(chave), [chave]);
  const efLocal = useLiveQuery(() => bancoLocal.efetivo.get(chave), [chave]);
  const prodLocal = useProducaoLocal(obraId, data);

  const pode = (p: string, area: string | null = null) => podeNaArea(contexto, orgAtual, obraId, area, p);
  const verGeral = podeVerGeral(contexto, orgAtual, obraId);
  const ativas = (cad.areas.data ?? []).filter((a) => a.ativa);
  const areaDaProducao = new Map([...(prodQ.data ?? []).map((p) => [p.id, p.area_id] as const), ...prodLocal.map((p) => [p.id, p.area_id] as const)]);
  const obra = cad.obras.data?.find((o) => o.id === obraId);
  return {
    obraId, data, config: configEfetiva(modeloVigente(modelos.data ?? [], obraId, obra?.construtora_id)?.config), anexosProntos: !rdo || regQ.isSuccess,
    contexto, org: orgAtual, eu: contexto.usuario?.id ?? '', pode, verGeral,
    obra, carregando: rdoQ.isLoading || cad.obras.isLoading || cad.areas.isLoading,
    rdo, rdoAreas, formularios: cad.formularios.data ?? [],
    areasVisiveis: ativas.filter((a) => verGeral || pode('registro.ver', a.id)),
    areasPreencher: ativas.filter((a) => pode('registro.preencher', a.id)),
    editavel: !rdo || rdo.status === 'em_preenchimento',
    dia: mesclarDia(rdo, diaLocal), diaLocal,
    efetivo: mesclarEfetivo(rdo, efLocal, efQ.data ?? []), efLocal,
    registros: mesclarRegistros(locais, regQ.data?.registros ?? []), anexos: regQ.data?.anexos ?? [], fotos,
    producaoAntiga: mesclarProducao(prodLocal, prodQ.data ?? []).map((p) => ({ ...p, area_id: areaDaProducao.get(p.id) ?? '' })),
    ocorrencias: oc.lista.filter((o) => o.obra_id === obraId && o.data_ocorrencia === data),
    trechos: trechos.data ?? [], estruturas: estruturas.data ?? [], atividades: atividades.data ?? [], fluxos: fluxos.data ?? [],
  };
}
export type RdoCompleto = ReturnType<typeof useRdoCompleto>;
