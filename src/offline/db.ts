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
  registro_id: string;    // id do registro ou da ocorrência (ver "alvo")
  alvo?: 'registro' | 'ocorrencia';   // ausente = registro (versão 1)
  fase?: 'registro' | 'tratativa' | 'conclusao';   // só para ocorrência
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

/** Lançamento de produção feito no aparelho (sobe pela fila). */
export interface ProducaoLocal {
  id: string;
  org: string;
  obra_id: string;
  data: string;
  area_id: string;
  atividade_id: string;
  estrutura_id: string | null;
  quantidade: number | null;
  observacao: string;
  status: StatusLocal;
  op_id?: string;
  erro?: string;
  excluir?: boolean;
  no_servidor?: boolean;  // já existe no servidor (exclusão precisa subir)
  criado_em: number;
  atualizado_em: number;
}

export interface OcorrenciaDados {
  tipo: 'ocorrencia' | 'pendencia';
  categoria: string;
  gravidade: 'baixa' | 'media' | 'alta' | 'critica';
  titulo: string;
  descricao: string | null;
  data_ocorrencia: string;
  estrutura_id: string | null;
  responsavel_id: string | null;
  responsavel_nome: string | null;
  prazo: string | null;
  status: 'aberta' | 'em_andamento' | 'concluida' | 'cancelada';
  retorno: string | null;
  concluida_em: string | null;
  motivo_cancelamento: string | null;
}

/** Ocorrência criada ou alterada no aparelho (sobe pela fila, com as fotos). */
export interface OcorrenciaLocal {
  id: string;
  org: string;
  obra_id: string;
  area_id: string;
  dados: OcorrenciaDados;
  alterados: (keyof OcorrenciaDados)[];   // só estes campos sobem (o servidor guarda o resto)
  revisao: number;
  status: StatusLocal;
  op_id?: string;
  erro?: string;
  servidor?: { revisao: number; dados: Record<string, unknown> };
  criado_em: number;
  atualizado_em: number;
}

/** Condições do dia do fiscal (clima, praticabilidade, efetivo). Uma por obra + data + área. */
export interface CondicoesDados {
  clima_manha: '' | 'bom' | 'nublado' | 'chuva' | 'chuva_forte';
  clima_tarde: '' | 'bom' | 'nublado' | 'chuva' | 'chuva_forte';
  condicao: '' | 'praticavel' | 'parcial' | 'impraticavel';
  efetivo: number | null;
  pluviometria_mm?: number | null;   // v1.4
  observacao: string;
}

/** Efetivo do dia (mão de obra e equipamentos) informado por esta pessoa. Chave: obra|data. */
export interface LinhaEfetivo { categoria: 'direta' | 'indireta' | 'equipamento'; empresa: string; descricao: string; quantidade: number }
export interface EfetivoLocal {
  id: string;            // `${obra}|${data}`
  org: string;
  obra_id: string;
  data: string;
  linhas: LinhaEfetivo[];
  status: StatusLocal;
  erro?: string;
  atualizado_em: number;
}
export interface CondicoesLocal {
  id: string;
  org: string;
  obra_id: string;
  data: string;
  area_id: string;
  dados: CondicoesDados;
  status: StatusLocal;
  erro?: string;
  atualizado_em: number;
}

export interface CacheItem { chave: string; valor: unknown; em: number }

class BancoLocal extends Dexie {
  registros!: Table<RegistroLocal, string>;
  fotos!: Table<FotoLocal, string>;
  cache!: Table<CacheItem, string>;
  producao!: Table<ProducaoLocal, string>;
  ocorrencias!: Table<OcorrenciaLocal, string>;
  condicoes!: Table<CondicoesLocal, string>;
  efetivo!: Table<EfetivoLocal, string>;

  constructor() {
    super('rdo-integrado');
    // Cada mudança futura: nova db.version(n+1) declarando só o que mudou.
    this.version(1).stores({
      registros: 'id, status, [obra_id+data], org',
      fotos: 'id, registro_id, status',
      cache: 'chave',
    });
    // v1.0: produção e ocorrências também funcionam sem internet
    this.version(2).stores({
      producao: 'id, status, [obra_id+data], org',
      ocorrencias: 'id, status, obra_id, org',
    });
    // v1.2: condições do dia por fiscal
    this.version(3).stores({
      condicoes: 'id, status, [obra_id+data+area_id], org',
    });
    // v1.4: efetivo do dia (mão de obra e equipamentos)
    this.version(4).stores({
      efetivo: 'id, status, obra_id, org',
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
