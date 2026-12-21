import { createContext, useContext } from 'react';
import type { Session } from '@supabase/supabase-js';
import type { Contexto } from '@/lib/permissions';

export interface Estado {
  carregando: boolean;
  sessao: Session | null;
  contexto: Contexto;
  orgAtual: string | null;
  /** Usuário entrou por link de convite ou recuperação e precisa definir senha. */
  precisaDefinirSenha: boolean;
  erroLink: boolean;
  setOrgAtual: (id: string) => void;
  recarregar: () => Promise<void>;
  senhaDefinida: () => void;
  sair: () => Promise<void>;
}

export const Ctx = createContext<Estado | null>(null);

export function useAuth(): Estado {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth fora do AuthProvider');
  return v;
}
