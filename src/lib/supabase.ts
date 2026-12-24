import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** Verdadeiro quando as variáveis do Supabase foram configuradas no build. */
export const supabaseConfigurado = Boolean(url && anon);

// Somente a chave anon/publishable vai para o navegador. A service role
// existe apenas nas Edge Functions (servidor).
export const supabase = createClient(url ?? 'http://localhost:54321', anon ?? 'chave-ausente', {
  auth: {
    flowType: 'pkce',
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    storageKey: 'rdo-integrado-auth',
  },
});

export type TipoLinkEmail = 'email' | 'signup' | 'invite' | 'recovery' | 'magiclink' | 'email_change';

const TIPOS: readonly string[] = ['email', 'signup', 'invite', 'recovery', 'magiclink', 'email_change'];

/** Dados de um link de e-mail lidos da URL de abertura do app. */
export interface LinkEmail {
  tokenHash?: string;          // modelo próprio: ?token_hash=&type=
  tipo?: TipoLinkEmail;
  accessToken?: string;        // modelo padrão de convite: #access_token=&refresh_token=
  refreshToken?: string;
  fluxo?: TipoLinkEmail;       // marca ?fluxo= posta pelo próprio app no redirectTo
  erro?: string;               // #error_description= (link vencido ou já usado)
}

/**
 * Lê os três formatos de link que o Supabase pode mandar e limpa da barra
 * de endereços o que for credencial. O ?code= do PKCE fica: a biblioteca
 * troca o código pela sessão sozinha (detectSessionInUrl).
 */
export function lerLinkEmail(href: string): { link: LinkEmail | null; urlLimpa: string | null } {
  const u = new URL(href);
  const link: LinkEmail = {};
  const qs = u.searchParams;
  const tipoQs = qs.get('type');
  if (qs.get('token_hash') && tipoQs && TIPOS.includes(tipoQs)) {
    link.tokenHash = qs.get('token_hash')!;
    link.tipo = tipoQs as TipoLinkEmail;
  }
  const fluxo = qs.get('fluxo');
  if (fluxo && TIPOS.includes(fluxo)) link.fluxo = fluxo as TipoLinkEmail;

  // Com HashRouter o fragmento pode ser "#/rota#access_token=…": vale o último "#"
  const h = u.hash;
  const frag = new URLSearchParams(h.slice(h.lastIndexOf('#') + 1));
  const temTokens = frag.get('access_token') && frag.get('refresh_token');
  if (temTokens) {
    link.accessToken = frag.get('access_token')!;
    link.refreshToken = frag.get('refresh_token')!;
    const t = frag.get('type');
    if (t && TIPOS.includes(t)) link.tipo = t as TipoLinkEmail;
  }
  const erro = frag.get('error_description') ?? frag.get('error');
  if (erro) link.erro = erro;

  if (Object.keys(link).length === 0) return { link: null, urlLimpa: null };
  ['token_hash', 'type', 'fluxo'].forEach((k) => qs.delete(k));
  const sujo = Boolean(link.tokenHash || temTokens || link.erro || link.fluxo);
  const busca = qs.toString();
  return { link, urlLimpa: sujo ? `${u.pathname}${busca ? `?${busca}` : ''}#/` : null };
}

// Lido no carregamento do módulo, antes de o roteador mexer no fragmento.
const inicial = typeof window === 'undefined' ? { link: null, urlLimpa: null } : lerLinkEmail(window.location.href);
if (inicial.urlLimpa) window.history.replaceState(null, '', inicial.urlLimpa);

let processamento: Promise<TipoLinkEmail | null> | null = null;

/**
 * Conclui o link de e-mail com que o app foi aberto (uma única vez).
 * Retorna o tipo (signup, invite, recovery…), ou null se não havia link.
 */
export function processarLinkDeEmail(link: LinkEmail | null = inicial.link): Promise<TipoLinkEmail | null> {
  processamento ??= (async () => {
    if (!link) return null;
    if (link.erro) throw new Error(link.erro);
    if (link.tokenHash && link.tipo) {
      const { error } = await supabase.auth.verifyOtp({ token_hash: link.tokenHash, type: link.tipo });
      if (error) throw error;
      return link.tipo;
    }
    if (link.accessToken && link.refreshToken) {
      const { error } = await supabase.auth.setSession({ access_token: link.accessToken, refresh_token: link.refreshToken });
      if (error) throw error;
      return link.tipo ?? link.fluxo ?? 'magiclink';
    }
    // ?fluxo=recovery&code=…: a biblioteca já trocou o código; só confirma a sessão
    if (link.fluxo) {
      const { data } = await supabase.auth.getSession();
      return data.session ? link.fluxo : null;
    }
    return null;
  })();
  return processamento;
}

/** Só para testes: permite processar outro link. */
export function reiniciarLinkDeEmail(): void { processamento = null; }

/** Endereço público do app (usado nos links de e-mail). */
export function urlDoApp(): string {
  return `${window.location.origin}${import.meta.env.BASE_URL}`;
}
