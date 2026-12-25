/**
 * Fila de sincronização: tudo grava no aparelho primeiro e sobe depois.
 * - Idempotente: cada envio leva um op_id persistido antes da chamada;
 *   se a rede cair no meio, o reenvio devolve o mesmo resultado.
 * - Nunca sobrescreve edição local pendente com dado do servidor.
 * - Conflito de revisão fica marcado para o usuário decidir.
 */
import { useSyncExternalStore } from 'react';
import { bancoLocal, type CondicoesLocal, type DiaLocal, type EfetivoLocal, type Nucleo, type FotoLocal, type OcorrenciaLocal, type ProducaoLocal, type RegistroLocal } from './db';
import { extensao, sha256 } from './fotos';

export type EstadoSync = 'online' | 'offline' | 'sincronizando' | 'sincronizado' | 'erro';

export interface ApiSync {
  salvarRegistro(r: RegistroLocal, opId: string): Promise<{ situacao: 'ok' | 'conflito'; revisao: number; dados?: Record<string, unknown>; nucleo?: Nucleo }>;
  excluirRegistro(id: string): Promise<void>;
  enviarArquivo(path: string, bytes: ArrayBuffer, mime: string): Promise<void>;
  registrarAnexo(f: FotoLocal, path: string, hash: string): Promise<void>;
  salvarProducao(p: ProducaoLocal, opId: string): Promise<void>;
  excluirProducao(id: string): Promise<void>;
  salvarOcorrencia(o: OcorrenciaLocal, opId: string, anexos: AnexoEnviado[]): Promise<{ situacao: 'ok' | 'conflito'; revisao: number; dados?: Record<string, unknown> }>;
  salvarCondicoes(c: CondicoesLocal): Promise<void>;
  salvarEfetivo(e: EfetivoLocal, opId: string): Promise<{ situacao: 'ok' | 'conflito'; revisao: number }>;
  salvarDia(d: DiaLocal, opId: string): Promise<{ situacao: 'ok' | 'conflito'; revisao: number; dados?: Record<string, unknown> }>;
}

/** Foto de ocorrência já no Storage, registrada junto com a ocorrência. */
export interface AnexoEnviado { id: string; path: string; mime: string; bytes: number; sha256: string; fase: string; latitude: number | null; longitude: number | null; capturado_em: string }

export const caminhoFoto = (f: FotoLocal) => f.alvo === 'ocorrencia'
  ? `org/${f.org}/obra/${f.obra_id}/ocorrencia/${f.registro_id}/${f.id}.${extensao(f.mime)}`
  : `org/${f.org}/obra/${f.obra_id}/registro/${f.registro_id}/${f.id}.${extensao(f.mime)}`;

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
  const [regs, fotos, prod, ocs, cond, efet, dia] = await Promise.all([
    bancoLocal.registros.where('status').anyOf('pendente', 'erro', 'conflito').count(),
    bancoLocal.fotos.filter((f) => f.alvo !== 'ocorrencia').count(),
    bancoLocal.producao.where('status').anyOf('pendente', 'erro').count(),
    bancoLocal.ocorrencias.where('status').anyOf('pendente', 'erro', 'conflito').count(),
    bancoLocal.condicoes.where('status').anyOf('pendente', 'erro').count(),
    bancoLocal.efetivo.where('status').anyOf('pendente', 'erro', 'conflito').count(),
    bancoLocal.dia.where('status').anyOf('pendente', 'erro', 'conflito').count(),
  ]);
  return regs + fotos + prod + ocs + cond + efet + dia;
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
    // 0. Limpeza: cópias locais já sincronizadas há mais de 24 h (o servidor é a fonte)
    const limite = Date.now() - 864e5;
    await bancoLocal.producao.where('status').equals('sincronizado').filter((x) => x.atualizado_em < limite).delete();
    await bancoLocal.ocorrencias.where('status').equals('sincronizado').filter((x) => x.atualizado_em < limite).delete();
    await bancoLocal.dia.where('status').equals('sincronizado').filter((x) => x.atualizado_em < limite).delete();
    await bancoLocal.efetivo.where('status').equals('sincronizado').filter((x) => x.atualizado_em < limite).delete();
    const comFoto = new Set((await bancoLocal.fotos.toArray()).map((f) => f.registro_id));
    await bancoLocal.registros.where('status').equals('sincronizado').filter((x) => x.atualizado_em < limite && !comFoto.has(x.id)).delete();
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
      // op_em marca o conteúdo que saiu com este op_id: se o envio cair e a pessoa continuar editando,
      // o servidor pode devolver o resultado do conteúdo antigo; nesse caso envia de novo com chave nova
      const opEm = r.op_id ? r.op_em ?? r.atualizado_em : r.atualizado_em;
      if (!r.op_id) await bancoLocal.registros.update(r.id, { op_id: opId, op_em: opEm });
      try {
        const res = await api.salvarRegistro({ ...r, op_id: opId }, opId);
        const atual = await bancoLocal.registros.get(r.id);
        if (!atual) continue;
        if (res.situacao === 'conflito') {
          await bancoLocal.registros.update(r.id, { status: 'conflito', op_id: undefined, op_em: undefined, servidor: { revisao: res.revisao, dados: res.dados ?? {}, nucleo: res.nucleo ?? undefined } });
          houveErro = true;
        } else if (atual.atualizado_em === opEm) {
          await bancoLocal.registros.update(r.id, { status: 'sincronizado', revisao: res.revisao, op_id: undefined, op_em: undefined, erro: undefined, servidor: undefined });
        } else {
          // Usuário editou durante o envio: mantém pendente sobre a nova revisão
          await bancoLocal.registros.update(r.id, { revisao: res.revisao, op_id: undefined, op_em: undefined });
        }
      } catch (e) {
        if (ehErroDeRede(e)) throw e;
        await bancoLocal.registros.update(r.id, { status: 'erro', erro: msg(e), op_id: undefined, op_em: undefined });
        houveErro = true;
      }
    }
    // 3. Fotos de registros já existentes no servidor
    for (const f of await bancoLocal.fotos.filter((x) => x.alvo !== 'ocorrencia').toArray()) {
      const reg = await bancoLocal.registros.get(f.registro_id);
      if (!reg || reg.revisao === 0) continue;
      const path = caminhoFoto(f);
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
    // 4. Produção: exclusões e lançamentos (ordem de criação)
    for (const p of await bancoLocal.producao.filter((x) => Boolean(x.excluir)).toArray()) {
      try {
        if (p.no_servidor) await api.excluirProducao(p.id);
        await bancoLocal.producao.delete(p.id);
      } catch (e) {
        if (ehErroDeRede(e)) throw e;
        await bancoLocal.producao.update(p.id, { status: 'erro', erro: msg(e) });
        houveErro = true;
      }
    }
    const filaProd = (await bancoLocal.producao.where('status').equals('pendente').toArray())
      .filter((p) => !p.excluir).sort((a, b) => a.criado_em - b.criado_em);
    for (const p of filaProd) {
      const opId = p.op_id ?? crypto.randomUUID();
      if (!p.op_id) await bancoLocal.producao.update(p.id, { op_id: opId });
      try {
        await api.salvarProducao(p, opId);
        const atual = await bancoLocal.producao.get(p.id);
        if (atual && atual.atualizado_em === p.atualizado_em) await bancoLocal.producao.update(p.id, { status: 'sincronizado', op_id: undefined, erro: undefined, no_servidor: true });
        else if (atual) await bancoLocal.producao.update(p.id, { op_id: undefined, no_servidor: true });
      } catch (e) {
        if (ehErroDeRede(e)) throw e;
        await bancoLocal.producao.update(p.id, { status: 'erro', erro: msg(e), op_id: undefined });
        houveErro = true;
      }
    }
    // 5. Ocorrências: sobe as fotos primeiro e registra tudo numa chamada
    const filaOc = (await bancoLocal.ocorrencias.where('status').equals('pendente').toArray()).sort((a, b) => a.criado_em - b.criado_em);
    for (const o of filaOc) {
      const opId = o.op_id ?? crypto.randomUUID();
      if (!o.op_id) await bancoLocal.ocorrencias.update(o.id, { op_id: opId });
      try {
        const fotos = await bancoLocal.fotos.where('registro_id').equals(o.id).filter((f) => f.alvo === 'ocorrencia').toArray();
        const anexos: AnexoEnviado[] = [];
        for (const f of fotos) {
          const path = caminhoFoto(f);
          await api.enviarArquivo(path, f.bytes, f.mime);
          anexos.push({ id: f.id, path, mime: f.mime, bytes: f.tamanho, sha256: await sha256(f.bytes), fase: f.fase ?? 'registro',
            latitude: f.latitude ?? null, longitude: f.longitude ?? null, capturado_em: new Date(f.capturado_em).toISOString() });
        }
        const res = await api.salvarOcorrencia({ ...o, op_id: opId }, opId, anexos);
        const atual = await bancoLocal.ocorrencias.get(o.id);
        if (!atual) continue;
        if (res.situacao === 'conflito') {
          await bancoLocal.ocorrencias.update(o.id, { status: 'conflito', op_id: undefined, servidor: { revisao: res.revisao, dados: res.dados ?? {} } });
          houveErro = true;
          continue;
        }
        await bancoLocal.fotos.bulkDelete(fotos.map((f) => f.id));
        if (atual.atualizado_em === o.atualizado_em) {
          await bancoLocal.ocorrencias.update(o.id, { status: 'sincronizado', revisao: res.revisao, alterados: [], op_id: undefined, erro: undefined, servidor: undefined });
        } else await bancoLocal.ocorrencias.update(o.id, { revisao: res.revisao, op_id: undefined });
      } catch (e) {
        if (ehErroDeRede(e)) throw e;
        await bancoLocal.ocorrencias.update(o.id, { status: 'erro', erro: msg(e), op_id: undefined });
        houveErro = true;
      }
    }
    // 6. Condições do dia (gravação por chave: reenviar não duplica)
    for (const c of await bancoLocal.condicoes.where('status').equals('pendente').toArray()) {
      try {
        await api.salvarCondicoes(c);
        const atual = await bancoLocal.condicoes.get(c.id);
        if (atual && atual.atualizado_em === c.atualizado_em) await bancoLocal.condicoes.update(c.id, { status: 'sincronizado', erro: undefined });
      } catch (e) {
        if (ehErroDeRede(e)) throw e;
        await bancoLocal.condicoes.update(c.id, { status: 'erro', erro: msg(e) });
        houveErro = true;
      }
    }
    // 7. Condições, observações e comentários do RDO (só os campos alterados aqui)
    for (const d of await bancoLocal.dia.where('status').equals('pendente').toArray()) {
      try {
        const res = await api.salvarDia(d, crypto.randomUUID());
        const atual = await bancoLocal.dia.get(d.id);
        if (!atual) continue;
        if (res.situacao === 'conflito') {
          await bancoLocal.dia.update(d.id, { status: 'conflito', servidor: { revisao: res.revisao, dados: res.dados ?? {} } });
          houveErro = true;
        } else if (atual.atualizado_em === d.atualizado_em) await bancoLocal.dia.update(d.id, { status: 'sincronizado', base: res.revisao, erro: undefined, servidor: undefined });
        else await bancoLocal.dia.update(d.id, { base: res.revisao });
      } catch (e) {
        if (ehErroDeRede(e)) throw e;
        await bancoLocal.dia.update(d.id, { status: 'erro', erro: msg(e) });
        houveErro = true;
      }
    }
    // 8. Efetivo do dia (lista única do RDO: reenviar não duplica)
    for (const f of await bancoLocal.efetivo.where('status').equals('pendente').toArray()) {
      try {
        const res = await api.salvarEfetivo(f, crypto.randomUUID());
        const atual = await bancoLocal.efetivo.get(f.id);
        if (!atual) continue;
        if (res.situacao === 'conflito') { await bancoLocal.efetivo.update(f.id, { status: 'conflito', revisao: res.revisao }); houveErro = true; }
        else if (atual.atualizado_em === f.atualizado_em) await bancoLocal.efetivo.update(f.id, { status: 'sincronizado', base: res.revisao, revisao: res.revisao, erro: undefined });
        else await bancoLocal.efetivo.update(f.id, { base: res.revisao });
      } catch (e) {
        if (ehErroDeRede(e)) throw e;
        await bancoLocal.efetivo.update(f.id, { status: 'erro', erro: msg(e) });
        houveErro = true;
      }
    }
    if (!houveErro && (await bancoLocal.efetivo.where('status').anyOf('erro', 'conflito').count()) > 0) houveErro = true;
    if (!houveErro && (await bancoLocal.dia.where('status').anyOf('erro', 'conflito').count()) > 0) houveErro = true;
    if (!houveErro && (await bancoLocal.condicoes.where('status').equals('erro').count()) > 0) houveErro = true;
    if (!houveErro && (await bancoLocal.registros.where('status').anyOf('erro', 'conflito').count()) > 0) houveErro = true;
    if (!houveErro && (await bancoLocal.producao.where('status').equals('erro').count()) > 0) houveErro = true;
    if (!houveErro && (await bancoLocal.ocorrencias.where('status').anyOf('erro', 'conflito').count()) > 0) houveErro = true;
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
