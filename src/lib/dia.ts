/** RDO do dia: junta o que está no aparelho com o servidor e grava alterações (regra única para tela e relatórios). */
import { agoraMs } from './tempo';
import type { EfetivoServidor, Rdo, RegistroServidor } from './dados';
import type { Dados } from './esquema';
import { bancoLocal, type DiaLocal, type EfetivoLocal, type LinhaEfetivo, type Nucleo, type RegistroLocal } from '@/offline/db';

export type ValoresDia = Record<string, unknown>;
export const CAMPOS_DIA = ['clima_manha', 'clima_tarde', 'condicao', 'pluviometria_mm', 'horario_trabalho', 'observacoes_gerais', 'comentario_contratada', 'comentario_contratante'] as const;
export const chaveDia = (obra: string, data: string) => `${obra}|${data}`;

export function valoresServidor(rdo: Rdo | null): ValoresDia {
  if (!rdo) return {};
  const v: ValoresDia = {};
  for (const k of CAMPOS_DIA) if (rdo[k] !== null && rdo[k] !== undefined) v[k] = k === 'pluviometria_mm' ? Number(rdo[k]) : rdo[k];
  for (const [b, c] of Object.entries(rdo.comentarios_blocos ?? {})) for (const l of ['contratada', 'contratante'] as const) if (c[l]) v[`comentario:${b}:${l}`] = c[l];
  for (const a of Object.keys(rdo.sem_ocorrencias ?? {})) v[`sem_ocorrencia:${a}`] = true;
  return v;
}

/** O que mudou aqui prevalece até o servidor devolver uma versão que já o contém. */
export function mesclarDia(rdo: Rdo | null, local: DiaLocal | undefined): ValoresDia {
  const v = valoresServidor(rdo);
  if (!local || (local.status === 'sincronizado' && (rdo?.dia_revisao ?? 0) >= local.base)) return v;
  return { ...v, ...local.campos };
}

export async function gravarDia(p: { org: string; obra: string; data: string; revisao: number }, campos: ValoresDia) {
  const id = chaveDia(p.obra, p.data);
  await bancoLocal.transaction('rw', bancoLocal.dia, async () => {
    const a = await bancoLocal.dia.get(id);
    const vivo = a && a.status !== 'sincronizado' ? a : undefined;
    await bancoLocal.dia.put({
      id, org: p.org, obra_id: p.obra, data: p.data, campos: { ...vivo?.campos, ...campos },
      base: vivo ? vivo.base : Math.max(p.revisao, a?.base ?? 0), status: vivo?.status === 'conflito' ? 'conflito' : 'pendente', servidor: vivo?.servidor,
      atualizado_em: Math.max(agoraMs(), (a?.atualizado_em ?? 0) + 1),
    });
  });
}

export async function resolverConflitoDia(id: string, manterMeu: boolean) {
  const a = await bancoLocal.dia.get(id);
  if (!a?.servidor) return;
  if (manterMeu) await bancoLocal.dia.update(id, { status: 'pendente', base: a.servidor.revisao, servidor: undefined, atualizado_em: agoraMs() });
  else await bancoLocal.dia.delete(id);
}

export function mesclarEfetivo(rdo: Rdo | null, local: EfetivoLocal | undefined, servidor: EfetivoServidor[]): LinhaEfetivo[] {
  if (local && !(local.status === 'sincronizado' && (rdo?.efetivo_revisao ?? 0) >= (local.revisao ?? 0))) return local.linhas;
  return servidor.map((x) => ({ categoria: x.categoria, empresa: x.empresa, descricao: x.descricao, quantidade: x.quantidade }));
}

export interface RegistroDia { id: string; area_id: string; versao: string; dados: Dados; nucleo: Nucleo | null; revisao: number; autorId: string | null; criado: number; local?: RegistroLocal }

/** Aparelho prevalece enquanto não subiu ou enquanto o servidor ainda não devolveu a revisão enviada. */
export function mesclarRegistros(locais: RegistroLocal[], servidor: RegistroServidor[]): RegistroDia[] {
  const mapa = new Map(locais.map((l) => [l.id, l]));
  const out: RegistroDia[] = [];
  for (const s of servidor) {
    const l = mapa.get(s.id);
    mapa.delete(s.id);
    if (l?.excluir) continue;
    const usaLocal = l && (l.status !== 'sincronizado' || l.revisao > s.revisao);
    out.push({ id: s.id, area_id: s.area_id, versao: usaLocal ? l.formulario_versao_id : s.formulario_versao_id, dados: usaLocal ? l.dados : s.dados,
      nucleo: (usaLocal ? l.nucleo : s.nucleo) ?? null, revisao: s.revisao, autorId: s.autor_id, criado: Date.parse(s.criado_em) || 0, local: l });
  }
  for (const l of mapa.values()) {
    if (l.excluir) continue;
    out.push({ id: l.id, area_id: l.area_id, versao: l.formulario_versao_id, dados: l.dados, nucleo: l.nucleo ?? null, revisao: l.revisao, autorId: null, criado: l.criado_em, local: l });
  }
  return out.sort((a, b) => a.criado - b.criado);
}

type BaseRegistro = Pick<RegistroLocal, 'id' | 'org' | 'obra_id' | 'data' | 'area_id' | 'formulario_versao_id' | 'revisao'>;

/** Salvamento automático da atividade: não perde a revisão nem a chave de envio que a fila atualiza em paralelo. */
export async function gravarAtividade(base: BaseRegistro, conteudo: { dados: Dados; nucleo: Nucleo }, excluir = false) {
  await bancoLocal.transaction('rw', bancoLocal.registros, async () => {
    const a = await bancoLocal.registros.get(base.id);
    const agora = agoraMs();
    await bancoLocal.registros.put({
      ...base, ...conteudo, revisao: Math.max(a?.revisao ?? 0, base.revisao), op_id: a?.op_id, op_em: a?.op_em, servidor: a?.servidor,
      status: a?.status === 'conflito' ? 'conflito' : 'pendente', criado_em: a?.criado_em ?? agora, atualizado_em: Math.max(agora, (a?.atualizado_em ?? 0) + 1),
      ...(excluir ? { excluir: true } : {}),
    });
  });
}
