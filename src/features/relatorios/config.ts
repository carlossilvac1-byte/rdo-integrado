/** Modelos de relatório: configuração, valores padrão e escolha do modelo vigente. */
import { ok, redeOuCache } from '@/lib/dados';
import { supabase } from '@/lib/supabase';

export const SECOES = ['condicoes', 'efetivo', 'equipamentos', 'quadro_areas', 'atividades', 'registros', 'impedimentos', 'ocorrencias', 'comentarios', 'fotos', 'historico', 'assinaturas'] as const;
/** Campos da atividade que o administrador pode dispensar (somem da tela e do PDF). Os obrigatórios não entram aqui. */
export const CAMPOS_OCULTAVEIS = ['quantidade_planejada', 'frente', 'empresa', 'responsavel', 'descricao', 'efetivo', 'equipamentos', 'horas_trabalhadas', 'paralisacao', 'observacoes', 'especificos'] as const;
export type CampoOcultavel = (typeof CAMPOS_OCULTAVEIS)[number];
export type Secao = (typeof SECOES)[number];

export interface ConfigRelatorio {
  titulo?: string;
  subtitulo?: string;
  rodape?: string;
  areas?: string[] | null;
  secoes?: Partial<Record<Secao | 'producao', boolean>>;
  logo_path?: string | null;
  logo_construtora?: boolean;
  catalogo_completo?: boolean;
  campos_ocultos?: string[];
  fotos_por_linha?: 1 | 2 | 3;
  assinaturas?: string[];
  layout?: 'padrao' | 'construtora';
  codigo_documento?: string;
  revisao_documento?: string;
}
export interface ModeloRelatorio { id: string; obra_id: string | null; construtora_id?: string | null; nome: string; padrao: boolean; ativo: boolean; config: ConfigRelatorio }

export interface ConfigEfetiva { titulo: string | null; subtitulo: string | null; rodape: string | null; areas: string[] | null; secoes: Record<Secao, boolean>; fotos_por_linha: 1 | 2 | 3; assinaturas: string[];
  layout: 'padrao' | 'construtora'; codigo_documento: string | null; revisao_documento: string | null;
  logo_path: string | null; logo_construtora: boolean; catalogo_completo: boolean; campos_ocultos: string[] }

const SECOES_PADRAO = Object.fromEntries(SECOES.map((x) => [x, true])) as Record<Secao, boolean>;

/** Preenche o que o modelo não define (sem modelo = relatório completo da v0.3 + produção e ocorrências). */
export function configEfetiva(c: ConfigRelatorio | null | undefined): ConfigEfetiva {
  const { producao, ...marcadas } = c?.secoes ?? {};
  const secoes = { ...SECOES_PADRAO, ...marcadas };
  // Modelos salvos antes da v2.0 chamavam as atividades de "producao"
  if (producao === false && marcadas.atividades === undefined) secoes.atividades = false;
  const assinaturas = (c?.assinaturas ?? []).filter((x) => x.trim()).slice(0, 4);
  return {
    titulo: c?.titulo?.trim() || null, subtitulo: c?.subtitulo?.trim() || null, rodape: c?.rodape?.trim() || null,
    areas: c?.areas && c.areas.length ? c.areas : null, secoes,
    fotos_por_linha: c?.fotos_por_linha ?? 2, assinaturas,
    layout: c?.layout === 'construtora' ? 'construtora' : 'padrao',
    codigo_documento: c?.codigo_documento?.trim() || null, revisao_documento: c?.revisao_documento?.trim() || null,
    logo_path: c?.logo_path || null, logo_construtora: c?.logo_construtora !== false, catalogo_completo: c?.catalogo_completo ?? c?.layout === 'construtora', campos_ocultos: c?.campos_ocultos ?? [],
  };
}

/** Do mais específico para o mais geral: obra, construtora da obra, organização. */
export function modeloVigente(modelos: ModeloRelatorio[], obra: string, construtora?: string | null): ModeloRelatorio | null {
  const ativos = modelos.filter((m) => m.ativo && m.padrao);
  return ativos.find((m) => m.obra_id === obra)
    ?? (construtora ? ativos.find((m) => !m.obra_id && m.construtora_id === construtora) : undefined)
    ?? ativos.find((m) => !m.obra_id && !m.construtora_id) ?? null;
}

export const obterModelos = (org: string) => redeOuCache<ModeloRelatorio[]>(`modelos:${org}`, async () =>
  ok(await supabase.from('modelos_relatorio').select('id,obra_id,construtora_id,nome,padrao,ativo,config').eq('organizacao_id', org)
    .is('excluido_em', null).order('nome')) as ModeloRelatorio[]);
