import Dexie, { type Table } from 'dexie';
import type { Dados } from '@/lib/esquema';

export type StatusLocal = 'pendente' | 'sincronizado' | 'erro' | 'conflito';

export interface RegistroLocal {
  id: string;
  org: string;
  obra_id: string;
  data: string;           // AAAA-MM-DD
  area_id: string;
  formulario_versao_id: string;
  dados: Dados;
  revisao: number;        // última revisão conhecida do servidor (0 = nunca enviado)
  status: StatusLocal;
  op_id?: string;         // chave de idempotência do envio em andamento
  erro?: string;
  excluir?: boolean;
  servidor?: { revisao: number; dados: Dados };  // versão do servidor em caso de conflito
  criado_em: number;
  atualizado_em: number;
}

export interface FotoLocal {
  id: string;
  registro_id: string;
  org: string;
  obra_id: string;
  campo: string;
  bytes: ArrayBuffer;     // NUNCA Blob: no iPhone o Blob fica ilegível após recarregar
  mime: string;
  tamanho: number;
  latitude?: number;
  longitude?: number;
  capturado_em: number;
  status: 'pendente' | 'erro';
  erro?: string;
}

export interface CacheItem { chave: string; valor: unknown; em: number }

class BancoLocal extends Dexie {
  registros!: Table<RegistroLocal, string>;
  fotos!: Table<FotoLocal, string>;
  cache!: Table<CacheItem, string>;

  constructor() {
    super('rdo-integrado');
    // Cada mudança futura: nova db.version(n+1) declarando só o que mudou.
    this.version(1).stores({
      registros: 'id, status, [obra_id+data], org',
      fotos: 'id, registro_id, status',
      cache: 'chave',
    });
  }
}

export const bancoLocal = new BancoLocal();

export async function lerCache<T>(chave: string): Promise<T | undefined> {
  try { return (await bancoLocal.cache.get(chave))?.valor as T | undefined; } catch { return undefined; }
}

export async function gravarCache(chave: string, valor: unknown): Promise<void> {
  try { await bancoLocal.cache.put({ chave, valor, em: Date.now() }); } catch { /* sem espaço: segue online */ }
}
