import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Aviso, Botao, Campo } from '@/components/ui';
import { supabase, supabaseConfigurado } from '@/lib/supabase';
import { useAuth } from './useAuth';
import { TelaPublica } from './TelaPublica';

export default function Entrar() {
  const { t } = useTranslation();
  const { erroLink } = useAuth();
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setErro('');
    setEnviando(true);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password: senha });
    setEnviando(false);
    if (error) setErro(t('auth.erroCredenciais'));
  }

  return (
    <TelaPublica titulo={t('auth.entrar')}>
      {!supabaseConfigurado && <div className="mb-4"><Aviso tipo="erro">{t('app.configuracaoAusente')}</Aviso></div>}
      {erroLink && <div className="mb-4"><Aviso tipo="erro">{t('auth.linkInvalido')}</Aviso></div>}
      <form onSubmit={enviar} className="space-y-4">
        <Campo rotulo={t('auth.email')} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <Campo rotulo={t('auth.senha')} type="password" autoComplete="current-password" required value={senha} onChange={(e) => setSenha(e.target.value)} />
        {erro && <Aviso tipo="erro">{erro}</Aviso>}
        <Botao type="submit" carregando={enviando} className="w-full">{t('auth.entrar')}</Botao>
      </form>
      <nav className="mt-6 flex flex-col items-center gap-3 text-sm">
        <Link to="/recuperar" className="text-marinho underline-offset-2 hover:underline">{t('auth.esqueciSenha')}</Link>
        <Link to="/cadastrar" className="font-semibold text-marinho underline-offset-2 hover:underline">{t('auth.criarConta')}</Link>
      </nav>
    </TelaPublica>
  );
}
