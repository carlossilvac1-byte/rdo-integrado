import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import i18n, { IDIOMAS } from '@/i18n';
import { contextoVazio, organizacoesAtivas, type Contexto } from '@/lib/permissions';
import { processarLinkDeEmail, supabase, type TipoLinkEmail } from '@/lib/supabase';
import { Ctx, type Estado } from './useAuth';

const CHAVE_ORG = 'rdo-org-atual';

function lerOrgSalva(): string | null {
  try { return localStorage.getItem(CHAVE_ORG); } catch { return null; }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [carregando, setCarregando] = useState(true);
  const [sessao, setSessao] = useState<Session | null>(null);
  const [contexto, setContexto] = useState<Contexto>(contextoVazio);
  const [orgAtual, setOrgAtualState] = useState<string | null>(lerOrgSalva);
  const [precisaDefinirSenha, setPrecisaDefinirSenha] = useState(false);
  const [erroLink, setErroLink] = useState(false);

  const carregarContexto = useCallback(async () => {
    // Ordem: aceitar convites pendentes → registrar acesso → ler contexto
    await supabase.rpc('aceitar_convites');
    await supabase.rpc('registrar_acesso');
    const { data, error } = await supabase.rpc('meu_contexto');
    if (error) throw error;
    const ctx = (data as Contexto) ?? contextoVazio;
    setContexto(ctx);
    const idioma = ctx.usuario?.idioma;
    if (idioma && (IDIOMAS as readonly string[]).includes(idioma) && i18n.language !== idioma) {
      void i18n.changeLanguage(idioma);
    }
    const ativas = organizacoesAtivas(ctx);
    setOrgAtualState((atual) => (atual && ativas.some((o) => o.id === atual) ? atual : ativas[0]?.id ?? null));
  }, []);

  useEffect(() => {
    let vivo = true;
    (async () => {
      let tipo: TipoLinkEmail | null = null;
      try { tipo = await processarLinkDeEmail(); } catch { if (vivo) setErroLink(true); }
      if (tipo === 'invite' || tipo === 'recovery') setPrecisaDefinirSenha(true);
      const { data } = await supabase.auth.getSession();
      if (!vivo) return;
      setSessao(data.session);
      if (data.session) {
        try { await carregarContexto(); } catch { /* tela mostra estado sem organização */ }
      }
      if (vivo) setCarregando(false);
    })();

    const { data: sub } = supabase.auth.onAuthStateChange((evento, s) => {
      setSessao(s);
      if (evento === 'PASSWORD_RECOVERY') setPrecisaDefinirSenha(true);
      if (evento === 'SIGNED_OUT') {
        setContexto(contextoVazio);
        setPrecisaDefinirSenha(false);
      }
      if (evento === 'SIGNED_IN') {
        // Evita chamar o Supabase dentro do callback (recomendação da biblioteca)
        setTimeout(() => { void carregarContexto().catch(() => undefined); }, 0);
      }
    });
    return () => { vivo = false; sub.subscription.unsubscribe(); };
  }, [carregarContexto]);

  const setOrgAtual = useCallback((id: string) => {
    setOrgAtualState(id);
    try { localStorage.setItem(CHAVE_ORG, id); } catch { /* armazenamento indisponível */ }
  }, []);

  const valor = useMemo<Estado>(() => ({
    carregando, sessao, contexto, orgAtual, precisaDefinirSenha, erroLink, setOrgAtual,
    recarregar: carregarContexto,
    senhaDefinida: () => setPrecisaDefinirSenha(false),
    sair: async () => { await supabase.auth.signOut(); },
  }), [carregando, sessao, contexto, orgAtual, precisaDefinirSenha, erroLink, setOrgAtual, carregarContexto]);

  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>;
}

