/** Modelos de relatório: configuração, valores padrão e escolha do modelo vigente. */
import { ok, redeOuCache } from '@/lib/dados';
import { supabase } from '@/lib/supabase';

export const SECOES = ['quadro_areas', 'registros', 'fotos', 'producao', 'ocorrencias', 'historico', 'assinaturas'] as const;
export type Secao = (typeof SECOES)[number];

export interface ConfigRelatorio {
  titulo?: string;
  subtitulo?: string;
  rodape?: string;
  areas?: string[] | null;
  secoes?: Partial<Record<Secao, boolean>>;
  fotos_por_linha?: 1 | 2 | 3;
  assinaturas?: string[];
  layout?: 'padrao' | 'construtora';
  codigo_documento?: string;
  revisao_documento?: string;
}
export interface ModeloRelatorio { id: string; obra_id: string | null; nome: string; padrao: boolean; ativo: boolean; config: ConfigRelatorio }

export interface ConfigEfetiva { titulo: string | null; subtitulo: string | null; rodape: string | null; areas: string[] | null; secoes: Record<Secao, boolean>; fotos_por_linha: 1 | 2 | 3; assinaturas: string[];
  layout: 'padrao' | 'construtora'; codigo_documento: string | null; revisao_documento: string | null }

const SECOES_PADRAO: Record<Secao, boolean> = { quadro_areas: true, registros: true, fotos: true, producao: true, ocorrencias: true, historico: true, assinaturas: false };

/** Preenche o que o modelo não define (sem modelo = relatório completo da v0.3 + produção e ocorrências). */
export function configEfetiva(c: ConfigRelatorio | null | undefined): ConfigEfetiva {
  const secoes = { ...SECOES_PADRAO, ...(c?.secoes ?? {}) };
  const assinaturas = (c?.assinaturas ?? []).filter((x) => x.trim()).slice(0, 4);
  if (!c?.secoes || c.secoes.assinaturas === undefined) secoes.assinaturas = assinaturas.length > 0;
  return {
    titulo: c?.titulo?.trim() || null, subtitulo: c?.subtitulo?.trim() || null, rodape: c?.rodape?.trim() || null,
    areas: c?.areas && c.areas.length ? c.areas : null, secoes,
    fotos_por_linha: c?.fotos_por_linha ?? 2, assinaturas,
    layout: c?.layout === 'construtora' ? 'construtora' : 'padrao',
    codigo_documento: c?.codigo_documento?.trim() || null, revisao_documento: c?.revisao_documento?.trim() || null,
  };
}

/** Modelo padrão da obra; se não houver, o padrão da organização. */
export function modeloVigente(modelos: ModeloRelatorio[], obra: string): ModeloRelatorio | null {
  const ativos = modelos.filter((m) => m.ativo && m.padrao);
  return ativos.find((m) => m.obra_id === obra) ?? ativos.find((m) => m.obra_id === null) ?? null;
}

export const obterModelos = (org: string) => redeOuCache<ModeloRelatorio[]>(`modelos:${org}`, async () =>
  ok(await supabase.from('modelos_relatorio').select('id,obra_id,nome,padrao,ativo,config').eq('organizacao_id', org)
    .is('excluido_em', null).order('nome')) as ModeloRelatorio[]);
