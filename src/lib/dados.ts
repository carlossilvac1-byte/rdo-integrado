/**
 * Acesso a dados: rede primeiro; sem internet, cadastros vêm do cache local.
 * A segurança é sempre do servidor (RLS); aqui só se organiza a leitura.
 */
import type { Esquema } from './esquema';
import { supabase } from './supabase';
import { gravarCache, lerCache, bancoLocal, type CondicoesLocal, type DiaLocal, type EfetivoLocal, type Nucleo, type FotoLocal, type OcorrenciaLocal, type ProducaoLocal, type RegistroLocal } from '@/offline/db';
import type { AnexoEnviado, ApiSync } from '@/offline/sync';

export interface Obra { id: string; organizacao_id: string; projeto_id: string; codigo: string; nome: string; status: string; tensao_kv: number | null; inicio_previsto: string | null; termino_previsto: string | null;
  contrato?: string | null; cliente?: string | null; data_ordem_servico?: string | null; horario_trabalho?: string | null; construtora_id?: string | null; catalogo?: string | null }
export interface Area { id: string; chave: string; nome_i18n: Record<string, string>; descricao_i18n: Record<string, string>; icone: string; ordem: number; ativa: boolean }
export interface Estrutura { id: string; obra_id: string; numero: string; tipo: string | null; latitude: number | null; longitude: number | null; impedimento?: string | null }
export interface Versao { id: string; numero: number; esquema: Esquema }
export interface FormularioPublicado { id: string; area_id: string; chave: string; nome_i18n: Record<string, string>; ordem: number; ativo: boolean; uso?: 'registro' | 'atividade'; versao: Versao | null }

export async function redeOuCache<T>(chave: string, buscar: () => Promise<T>): Promise<T> {
  if (navigator.onLine) {
    try {
      const v = await buscar();
      await gravarCache(chave, v);
      return v;
    } catch (e) {
      const c = await lerCache<T>(chave);
      if (c !== undefined) return c;
      throw e;
    }
  }
  const c = await lerCache<T>(chave);
  if (c === undefined) throw new Error('semCache');
  return c;
}

export const ok = <T>(r: { data: T | null; error: unknown }): T => { if (r.error) throw r.error; return r.data as T; };

export const obterObras = (org: string) => redeOuCache<Obra[]>(`obras:${org}`, async () =>
  ok(await supabase.from('obras').select('*')
    .eq('organizacao_id', org).is('excluido_em', null).order('codigo')));

export const obterAreas = (org: string) => redeOuCache<Area[]>(`areas:${org}`, async () =>
  ok(await supabase.from('areas').select('id,chave,nome_i18n,descricao_i18n,icone,ordem,ativa')
    .eq('organizacao_id', org).is('excluido_em', null).order('ordem')));

export const obterEstruturas = (obra: string) => redeOuCache<Estrutura[]>(`estruturas:${obra}`, async () =>
  ok(await supabase.from('estruturas').select('id,obra_id,numero,tipo,latitude,longitude,impedimento')
    .eq('obra_id', obra).is('excluido_em', null).order('ordem').order('numero')));

export const obterFormularios = (org: string) => redeOuCache<FormularioPublicado[]>(`formularios:${org}`, async () => {
  const lista = ok(await supabase.from('formularios')
    .select('id,area_id,chave,nome_i18n,ordem,ativo,uso,versao:formulario_versoes!formularios_versao_publicada_fk(id,numero,esquema)')
    .eq('organizacao_id', org).is('excluido_em', null).order('ordem').order('chave')) as unknown as FormularioPublicado[];
  for (const f of lista) if (f.versao) await gravarCache(`versao:${f.versao.id}`, f.versao);
  return lista;
});

/** Versão específica (registros antigos continuam presos à sua versão). */
export const obterVersao = (id: string) => redeOuCache<Versao>(`versao:${id}`, async () =>
  ok(await supabase.from('formulario_versoes').select('id,numero,esquema').eq('id', id).single()) as Versao);

/** Baixa tudo o que o técnico precisa para trabalhar sem internet. */
export async function baixarCadastros(org: string): Promise<void> {
  const [obras] = await Promise.all([obterObras(org), obterAreas(org), obterFormularios(org)]);
  await Promise.all(obras.filter((o) => o.status === 'ativa').flatMap((o) => [obterEstruturas(o.id).catch(() => undefined), obterTrechos(o.id).catch(() => undefined)]));
}

// ------------------------------------------------------------------ RDO
export interface Rdo { id: string; organizacao_id: string; obra_id: string; data: string; numero: number; status: 'em_preenchimento' | 'consolidado' | 'fechado'; parcial: boolean; justificativa: string | null; versao_atual: number; consolidado_em: string | null; fechado_em: string | null; comentario_contratada?: string | null; comentario_contratante?: string | null;
  clima_manha?: string | null; clima_tarde?: string | null; condicao?: string | null; pluviometria_mm?: number | string | null; horario_trabalho?: string | null;
  observacoes_gerais?: string | null; comentarios_blocos?: Record<string, { contratada?: string | null; contratante?: string | null }>;
  sem_ocorrencias?: Record<string, { por: string; em: string }>; dia_revisao?: number; dia_alteracoes?: Record<string, { por: string; em: string; rev: number }>;
  efetivo_revisao?: number; efetivo_por?: string | null; efetivo_em?: string | null }
export type StatusArea = 'nao_iniciado' | 'em_preenchimento' | 'pendente_validacao' | 'revisado' | 'aprovado' | 'devolvido';
export interface RdoArea { id: string; rdo_id: string; obra_id: string; area_id: string; status: StatusArea; sem_ocorrencia: boolean; observacao: string | null; motivo_devolucao: string | null; enviado_em: string | null; aprovado_em: string | null; enviado_por?: string | null; aprovado_por?: string | null }
export interface RegistroServidor { id: string; rdo_area_id: string; area_id: string; formulario_versao_id: string; dados: Record<string, unknown>; nucleo?: Nucleo | null; revisao: number; autor_id: string; criado_em: string; atualizado_em: string }
export interface Anexo { id: string; registro_id: string; campo_chave: string; storage_path: string; mime: string; bytes: number }

export async function obterRdo(obra: string, data: string): Promise<{ rdo: Rdo | null; areas: RdoArea[] }> {
  return redeOuCache(`rdo:${obra}:${data}`, async () => {
    const rdo = ok(await supabase.from('rdos').select('*').eq('obra_id', obra).eq('data', data).maybeSingle()) as Rdo | null;
    if (!rdo) return { rdo: null, areas: [] };
    const areas = ok(await supabase.from('rdo_areas').select('*').eq('rdo_id', rdo.id)) as RdoArea[];
    return { rdo, areas };
  });
}

export async function listarRdos(org: string, desde: string): Promise<Rdo[]> {
  return redeOuCache(`rdos:${org}:${desde}`, async () =>
    ok(await supabase.from('rdos').select('*').eq('organizacao_id', org).gte('data', desde).order('data', { ascending: false }).limit(200)) as Rdo[]);
}

export async function listarAreasDosRdos(ids: string[]): Promise<RdoArea[]> {
  if (!ids.length) return [];
  return redeOuCache(`rdo_areas:${ids.slice().sort().join(',').slice(0, 300)}`, async () =>
    ok(await supabase.from('rdo_areas').select('*').in('rdo_id', ids)) as RdoArea[]);
}

export async function obterRegistrosServidor(rdoArea: string): Promise<{ registros: RegistroServidor[]; anexos: Anexo[] }> {
  return redeOuCache(`registros:${rdoArea}`, async () => {
    const registros = ok(await supabase.from('registros').select('id,rdo_area_id,area_id,formulario_versao_id,dados,revisao,autor_id,criado_em,atualizado_em')
      .eq('rdo_area_id', rdoArea).is('excluido_em', null).order('criado_em')) as RegistroServidor[];
    const anexos = registros.length ? ok(await supabase.from('anexos').select('id,registro_id,campo_chave,storage_path,mime,bytes')
      .in('registro_id', registros.map((r) => r.id)).is('excluido_em', null)) as Anexo[] : [];
    return { registros, anexos };
  });
}

/** Todos os registros do RDO que o usuário pode ver (todas as áreas). */
export const obterRegistrosRdo = (rdo: string) => redeOuCache<{ registros: RegistroServidor[]; anexos: Anexo[] }>(`registros_rdo:${rdo}`, async () => {
  const registros = ok(await supabase.from('registros').select('id,rdo_area_id,area_id,formulario_versao_id,dados,nucleo,revisao,autor_id,criado_em,atualizado_em')
    .eq('rdo_id', rdo).is('excluido_em', null).order('criado_em')) as RegistroServidor[];
  const anexos = registros.length ? ok(await supabase.from('anexos').select('id,registro_id,campo_chave,storage_path,mime,bytes')
    .in('registro_id', registros.map((r) => r.id)).is('excluido_em', null).order('criado_em')) as Anexo[] : [];
  return { registros, anexos };
});

export interface Trecho { id: string; obra_id: string; nome: string; ordem: number; catalogo: string | null }
/** Blocos da obra (ex.: linha e seccionamento). Sem blocos, a obra é um bloco só. */
export const obterTrechos = (obra: string) => redeOuCache<Trecho[]>(`trechos:${obra}`, async () =>
  ok(await supabase.from('trechos').select('id,obra_id,nome,ordem,catalogo').eq('obra_id', obra).is('excluido_em', null).order('ordem').order('nome')) as Trecho[]);

export interface Empresa { id: string; tipo: 'concessionaria' | 'construtora' | 'outra'; razao_social: string; nome_fantasia: string | null; cnpj: string | null; ativa: boolean; logo_path: string | null }
export const obterEmpresas = (org: string) => redeOuCache<Empresa[]>(`empresas:${org}`, async () =>
  ok(await supabase.from('empresas').select('id,tipo,razao_social,nome_fantasia,cnpj,ativa,logo_path').eq('organizacao_id', org).is('excluido_em', null).order('razao_social')) as Empresa[]);

export async function urlsAssinadas(paths: string[]): Promise<Record<string, string>> {
  if (!paths.length || !navigator.onLine) return {};
  const { data } = await supabase.storage.from('evidencias').createSignedUrls(paths, 600);
  return Object.fromEntries((data ?? []).filter((d) => d.signedUrl).map((d) => [d.path, d.signedUrl]));
}

// ------------------------------------------------------------------ API da fila
export const apiSupabase: ApiSync = {
  async salvarRegistro(r: RegistroLocal, opId: string) {
    const { data, error } = await supabase.rpc('salvar_registro', {
      p_id: r.id, p_obra: r.obra_id, p_data: r.data, p_area: r.area_id, p_formulario_versao: r.formulario_versao_id,
      p_dados: r.dados, p_revisao_base: r.revisao, p_client_op: opId, p_criado_no_aparelho_em: new Date(r.criado_em).toISOString(),
      ...(r.nucleo ? { p_nucleo: r.nucleo } : {}),
    });
    if (error) throw error;
    return data;
  },
  async excluirRegistro(id: string) {
    const { error } = await supabase.rpc('excluir_registro', { p_id: id });
    if (error) throw error;
  },
  async enviarArquivo(path: string, bytes: ArrayBuffer, mime: string) {
    const { error } = await supabase.storage.from('evidencias').upload(path, new Uint8Array(bytes), { contentType: mime, upsert: false });
    if (error && !/exists|duplicate/i.test(error.message)) throw error;   // já enviado antes: segue
  },
  async registrarAnexo(f: FotoLocal, path: string, hash: string) {
    const { error } = await supabase.rpc('registrar_anexo', {
      p_id: f.id, p_registro: f.registro_id, p_campo: f.campo, p_path: path, p_mime: f.mime, p_bytes: f.tamanho,
      p_sha256: hash, p_lat: f.latitude ?? null, p_lng: f.longitude ?? null, p_capturado_em: new Date(f.capturado_em).toISOString(),
    });
    if (error) throw error;
  },
  async salvarProducao(p: ProducaoLocal, opId: string) {
    const { error } = await supabase.rpc('salvar_producao', {
      p_id: p.id, p_obra: p.obra_id, p_data: p.data, p_atividade: p.atividade_id, p_estrutura: p.estrutura_id,
      p_quantidade: p.quantidade, p_observacao: p.observacao || null, p_client_op: opId,
    });
    if (error) throw error;
  },
  async excluirProducao(id: string) {
    const { error } = await supabase.rpc('excluir_producao', { p_id: id });
    if (error) throw error;
  },
  async salvarOcorrencia(o: OcorrenciaLocal, opId: string, anexos: AnexoEnviado[]) {
    // Só os campos alterados no aparelho sobem; o servidor mantém o resto (e confere a revisão)
    const dados = o.revisao === 0 ? o.dados : Object.fromEntries(o.alterados.map((k) => [k, o.dados[k]]));
    const { data, error } = await supabase.rpc('salvar_ocorrencia', {
      p_id: o.id, p_obra: o.obra_id, p_area: o.area_id, p_dados: dados, p_revisao_base: o.revisao, p_client_op: opId, p_anexos: anexos,
    });
    if (error) throw error;
    return data;
  },
  async salvarEfetivo(e: EfetivoLocal, opId: string) {
    const { data, error } = await supabase.rpc('salvar_efetivo_rdo', { p_obra: e.obra_id, p_data: e.data, p_linhas: e.linhas, p_base: e.base ?? null, p_client_op: opId });
    if (error) throw error;
    return data;
  },
  async salvarDia(d: DiaLocal, opId: string) {
    const { data, error } = await supabase.rpc('salvar_dia', { p_obra: d.obra_id, p_data: d.data, p_dados: d.campos, p_base: d.base, p_client_op: opId });
    if (error) throw error;
    return data;
  },
  async salvarCondicoes(c: CondicoesLocal) {
    const { error } = await supabase.rpc('salvar_condicoes', { p_id: c.id, p_obra: c.obra_id, p_data: c.data, p_area: c.area_id, p_dados: c.dados });
    if (error) throw error;
  },
};

export interface CondicoesServidor { id: string; area_id: string; autor_id: string; clima_manha: string | null; clima_tarde: string | null; condicao: string | null; efetivo: number | null; observacao: string | null; pluviometria_mm?: number | null }

export interface EfetivoServidor { id: string; autor_id: string; data: string; categoria: 'direta' | 'indireta' | 'equipamento'; empresa: string; descricao: string; quantidade: number; ordem: number }

/** Efetivo do dia visível ao usuário (o próprio; quem vê o geral, todos). Banco sem a tabela: vazio. */
export const obterEfetivo = (obra: string, data: string) => redeOuCache<EfetivoServidor[]>(`efetivo:${obra}:${data}`, async () => {
  const r = await supabase.from('efetivo_dia').select('id,autor_id,data,categoria,empresa,descricao,quantidade,ordem')
    .eq('obra_id', obra).eq('data', data).is('excluido_em', null).order('ordem');
  if (r.error && /PGRST205|42P01/.test(String((r.error as { code?: string }).code))) return [];
  return ok(r) as EfetivoServidor[];
});

/** Lista de efetivo do último dia informado antes da data (para "copiar do dia anterior"). */
export async function ultimoEfetivo(obra: string, antes: string): Promise<EfetivoServidor[]> {
  const r = await supabase.from('efetivo_dia').select('id,autor_id,data,categoria,empresa,descricao,quantidade,ordem')
    .eq('obra_id', obra).lt('data', antes).is('excluido_em', null).order('data', { ascending: false }).order('ordem').limit(300);
  if (r.error) return [];
  const lista = (r.data ?? []) as EfetivoServidor[];
  return lista.filter((x) => x.data === lista[0]?.data);
}

/** Condições do dia que o usuário pode ver (as próprias; quem vê o geral, todas). Banco sem a tabela: lista vazia. */
export const obterCondicoes = (obra: string, data: string) => redeOuCache<CondicoesServidor[]>(`condicoes:${obra}:${data}`, async () => {
  const r = await supabase.from('condicoes_dia').select('*')
    .eq('obra_id', obra).eq('data', data).is('excluido_em', null).order('criado_em');
  if (r.error && /PGRST205|42P01/.test(String((r.error as { code?: string }).code))) return [];
  return ok(r) as CondicoesServidor[];
});

export async function registrosLocais(obra: string, data: string, area: string) {
  return (await bancoLocal.registros.where('[obra_id+data]').equals([obra, data]).toArray()).filter((r) => r.area_id === area && !r.excluir);
}

/** Converte "2026-12-21" para exibição, sem fuso horário. */
export function dataBr(iso: string, idioma = 'pt-BR'): string {
  const [a, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(a!, (m ?? 1) - 1, d ?? 1)).toLocaleDateString(idioma, { timeZone: 'UTC' });
}

export function hojeIso(): string {
  const agora = new Date();
  const local = new Date(agora.getTime() - agora.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

export const numeroRdo = (codigoObra: string, numero: number) => `${codigoObra}-${String(numero).padStart(4, '0')}`;

/** Data (AAAA-MM-DD) de n dias atrás. */
export function diasAtras(n: number): string {
  return new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
}
