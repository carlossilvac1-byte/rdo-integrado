import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Aviso, Botao, Campo } from '@/components/ui';
import { supabase, urlDoApp } from '@/lib/supabase';
import { TelaPublica } from './TelaPublica';

export default function RecuperarSenha() {
  const { t } = useTranslation();
  const [email, setEmail] = useState('');
  const [feito, setFeito] = useState(false);
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setEnviando(true);
    // A resposta é sempre a mesma, exista ou não o e-mail (evita enumeração).
    await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${urlDoApp()}?fluxo=recovery` });
    setEnviando(false);
    setFeito(true);
  }

  return (
    <TelaPublica titulo={t('auth.esqueciSenha')}>
      {feito ? <Aviso tipo="sucesso">{t('auth.linkEnviado')}</Aviso> : (
        <form onSubmit={enviar} className="space-y-4">
          <Campo rotulo={t('auth.email')} type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <Botao type="submit" carregando={enviando} className="w-full">{t('auth.enviarLink')}</Botao>
        </form>
      )}
      <p className="mt-6 text-center text-sm"><Link to="/entrar" className="text-marinho hover:underline">{t('app.voltar')}</Link></p>
    </TelaPublica>
  );
}
