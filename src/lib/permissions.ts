/**
 * Espelho das permissões para montar menus e esconder botões.
 * NÃO é segurança: o servidor (RLS + RPCs) decide o acesso de verdade.
 */
export type StatusMembro = 'aguardando' | 'convite_enviado' | 'ativo' | 'bloqueado' | 'rejeitado';

export interface OrganizacaoContexto {
  id: string;
  slug: string;
  nome: string;
  logo_path: string | null;
  idiomas: string[];
  status: StatusMembro;
  permissoes: string[];
}

export interface VinculoContexto {
  organizacao_id: string;
  obra_id: string | null;
  area_id: string | null;
  permissoes: string[];
}

export interface Contexto {
  usuario: { id: string; email: string; nome: string; idioma: string; superadmin: boolean; status: string } | null;
  organizacoes: OrganizacaoContexto[];
  vinculos: VinculoContexto[];
}

export const contextoVazio: Contexto = { usuario: null, organizacoes: [], vinculos: [] };

export function organizacoesAtivas(ctx: Contexto): OrganizacaoContexto[] {
  return ctx.organizacoes.filter((o) => o.status === 'ativo');
}

export function podeNaOrganizacao(ctx: Contexto, orgId: string | null, permissao: string): boolean {
  if (ctx.usuario?.superadmin) return true;
  if (!orgId) return false;
  const org = ctx.organizacoes.find((o) => o.id === orgId && o.status === 'ativo');
  return Boolean(org?.permissoes.includes(permissao));
}

/** Tem a permissão em pelo menos uma obra (ou em todas) da organização. */
export function podeEmAlgumaObra(ctx: Contexto, orgId: string | null, permissao: string): boolean {
  if (ctx.usuario?.superadmin) return true;
  if (!orgId) return false;
  const ativa = ctx.organizacoes.some((o) => o.id === orgId && o.status === 'ativo');
  return ativa && ctx.vinculos.some((v) => v.organizacao_id === orgId && v.permissoes.includes(permissao));
}

export function ehAdministrador(ctx: Contexto, orgId: string | null): boolean {
  if (ctx.usuario?.superadmin) return true;
  const org = ctx.organizacoes.find((o) => o.id === orgId && o.status === 'ativo');
  return Boolean(org?.permissoes.some((p) => p.startsWith('admin.')));
}

/** Permissão operacional numa obra e área específicas (espelho de privado.pode). */
export function podeNaArea(ctx: Contexto, orgId: string | null, obraId: string, areaId: string | null, permissao: string): boolean {
  if (ctx.usuario?.superadmin) return true;
  if (!orgId || !ctx.organizacoes.some((o) => o.id === orgId && o.status === 'ativo')) return false;
  return ctx.vinculos.some((v) => v.organizacao_id === orgId
    && (v.obra_id === null || v.obra_id === obraId)
    && (areaId === null || v.area_id === null || v.area_id === areaId)
    && v.permissoes.includes(permissao));
}

/** Vê o RDO Geral e os lançamentos de todos os fiscais da obra (espelho de rdo.ver_geral no servidor). */
export function podeVerGeral(ctx: Contexto, orgId: string | null, obraId: string): boolean {
  return podeNaArea(ctx, orgId, obraId, null, 'rdo.ver_geral');
}

/** Vê os lançamentos de todos os fiscais da área: quem vê o geral ou quem revisa/aprova/devolve a área. */
export function podeVerArea(ctx: Contexto, orgId: string | null, obraId: string, areaId: string): boolean {
  return podeVerGeral(ctx, orgId, obraId)
    || ['registro.revisar', 'registro.aprovar', 'registro.devolver'].some((p) => podeNaArea(ctx, orgId, obraId, areaId, p));
}
