/**
 * Fila de sincronização: tudo grava no aparelho primeiro e sobe depois.
 * - Idempotente: cada envio leva um op_id persistido antes da chamada;
 *   se a rede cair no meio, o reenvio devolve o mesmo resultado.
 * - Nunca sobrescreve edição local pendente com dado do servidor.
 * - Conflito de revisão fica marcado para o usuário decidir.
 */
import { useSyncExternalStore } from 'react';
import { bancoLocal, type FotoLocal, type RegistroLocal } from './db';
import { extensao, sha256 } from './fotos';

export type EstadoSync = 'online' | 'offline' | 'sincronizando' | 'sincronizado' | 'erro';

export interface ApiSync {
  salvarRegistro(r: RegistroLocal, opId: string): Promise<{ situacao: 'ok' | 'conflito'; revisao: number; dados?: Record<string, unknown> }>;
  excluirRegistro(id: string): Promise<void>;
  enviarArquivo(path: string, bytes: ArrayBuffer, mime: string): Promise<void>;
  registrarAnexo(f: FotoLocal, path: string, hash: string): Promise<void>;
}

/** Erro de rede (tentar de novo depois) ou recusa definitiva do servidor? */
export function ehErroDeRede(e: unknown): boolean {
  if (!e || typeof e !== 'object') return true;
  const x = e as { code?: string; message?: string; status?: number };
  if (x.code && /^(42501|22023|P0002|23505|PGRST)/.test(x.code)) return false;
  if (x.status && x.status >= 400 && x.status < 500 && x.status !== 408 && x.status !== 429) return false;
  return /fetch|network|timeout|Load failed|Failed|offline/i.test(x.message ?? '') || !x.code;
}

const msg = (e: unknown) => (e && typeof e === 'object' && 'message' in e ? String((e as any).message) : String(e));

// ------------------------------------------------------------------ estado
let estado: EstadoSync = (typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'online') as EstadoSync;
let pendentes = 0;
const ouvintes = new Set<() => void>();
let instantaneo = { estado, pendentes };
function publicar(novo: Partial<{ estado: EstadoSync; pendentes: number }>) {
  estado = novo.estado ?? estado;
  pendentes = novo.pendentes ?? pendentes;
  instantaneo = { estado, pendentes };
  ouvintes.forEach((f) => f());
}
export function useSync() {
  return useSyncExternalStore((f) => { ouvintes.add(f); return () => ouvintes.delete(f); }, () => instantaneo, () => instantaneo);
}

export async function contarPendentes(): Promise<number> {
  const regs = await bancoLocal.registros.where('status').anyOf('pendente', 'erro', 'conflito').count();
  const fotos = await bancoLocal.fotos.count();
  return regs + fotos;
}

// ------------------------------------------------------------------ ciclo
let rodando: Promise<EstadoSync> | null = null;

export function sincronizar(api: ApiSync): Promise<EstadoSync> {
  if (!rodando) rodando = ciclo(api).finally(() => { rodando = null; });
  return rodando;
}

async function ciclo(api: ApiSync): Promise<EstadoSync> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    publicar({ estado: 'offline', pendentes: await contarPendentes() });
    return 'offline';
  }
  publicar({ estado: 'sincronizando' });
  let houveErro = false;
  try {
    // 1. Exclusões
    for (const r of await bancoLocal.registros.filter((x) => Boolean(x.excluir)).toArray()) {
      if (r.revisao > 0) await api.excluirRegistro(r.id);
      await bancoLocal.transaction('rw', bancoLocal.registros, bancoLocal.fotos, async () => {
        await bancoLocal.fotos.where('registro_id').equals(r.id).delete();
        await bancoLocal.registros.delete(r.id);
      });
    }
    // 2. Registros (ordem de criação)
    const fila = (await bancoLocal.registros.where('status').equals('pendente').toArray()).sort((a, b) => a.criado_em - b.criado_em);
    for (const r of fila) {
      const opId = r.op_id ?? crypto.randomUUID();
      if (!r.op_id) await bancoLocal.registros.update(r.id, { op_id: opId });
      try {
        const res = await api.salvarRegistro({ ...r, op_id: opId }, opId);
        const atual = await bancoLocal.registros.get(r.id);
        if (!atual) continue;
        if (res.situacao === 'conflito') {
          await bancoLocal.registros.update(r.id, { status: 'conflito', op_id: undefined, servidor: { revisao: res.revisao, dados: res.dados ?? {} } });
          houveErro = true;
        } else if (atual.atualizado_em === r.atualizado_em) {
          await bancoLocal.registros.update(r.id, { status: 'sincronizado', revisao: res.revisao, op_id: undefined, erro: undefined, servidor: undefined });
        } else {
          // Usuário editou durante o envio: mantém pendente sobre a nova revisão
          await bancoLocal.registros.update(r.id, { revisao: res.revisao, op_id: undefined });
        }
      } catch (e) {
        if (ehErroDeRede(e)) throw e;
        await bancoLocal.registros.update(r.id, { status: 'erro', erro: msg(e), op_id: undefined });
        houveErro = true;
      }
    }
    // 3. Fotos de registros já existentes no servidor
    for (const f of await bancoLocal.fotos.toArray()) {
      const reg = await bancoLocal.registros.get(f.registro_id);
      if (!reg || reg.revisao === 0) continue;
      const path = `org/${f.org}/obra/${f.obra_id}/registro/${f.registro_id}/${f.id}.${extensao(f.mime)}`;
      try {
        await api.enviarArquivo(path, f.bytes, f.mime);
        await api.registrarAnexo(f, path, await sha256(f.bytes));
        await bancoLocal.fotos.delete(f.id);
      } catch (e) {
        if (ehErroDeRede(e)) throw e;
        await bancoLocal.fotos.update(f.id, { status: 'erro', erro: msg(e) });
        houveErro = true;
      }
    }
    if (!houveErro && (await bancoLocal.registros.where('status').anyOf('erro', 'conflito').count()) > 0) houveErro = true;
    const final: EstadoSync = houveErro ? 'erro' : 'sincronizado';
    publicar({ estado: final, pendentes: await contarPendentes() });
    return final;
  } catch {
    const final: EstadoSync = typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'erro';
    publicar({ estado: final, pendentes: await contarPendentes() });
    return final;
  }
}

/** Marca o estado como offline/online quando a rede muda (sem esperar o ciclo). */
export function registrarEventosDeRede(api: ApiSync) {
  const online = () => void sincronizar(api);
  const offline = () => void contarPendentes().then((n) => publicar({ estado: 'offline', pendentes: n }));
  const oculto = () => { if (document.visibilityState === 'hidden') void sincronizar(api); };
  window.addEventListener('online', online);
  window.addEventListener('offline', offline);
  document.addEventListener('visibilitychange', oculto);
  const timer = window.setInterval(() => void sincronizar(api), 30_000);
  void sincronizar(api);
  return () => {
    window.removeEventListener('online', online);
    window.removeEventListener('offline', offline);
    document.removeEventListener('visibilitychange', oculto);
    window.clearInterval(timer);
  };
}
