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

/**
 * Links de e-mail (confirmação, convite, recuperação) chegam como
 * ?token_hash=...&type=... — formato que funciona com HashRouter.
 * Retorna o tipo processado, ou null se a URL não tinha link de e-mail.
 */
export async function processarLinkDeEmail(loc: Location = window.location): Promise<TipoLinkEmail | null> {
  const qs = new URLSearchParams(loc.search);
  const tokenHash = qs.get('token_hash');
  const tipo = qs.get('type') as TipoLinkEmail | null;
  if (!tokenHash || !tipo) return null;
  const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: tipo });
  // Remove o token da barra de endereços em qualquer caso
  window.history.replaceState(null, '', loc.pathname + loc.hash);
  if (error) throw error;
  return tipo;
}

/** Endereço público do app (usado nos links de e-mail). */
export function urlDoApp(): string {
  return `${window.location.origin}${import.meta.env.BASE_URL}`;
}
