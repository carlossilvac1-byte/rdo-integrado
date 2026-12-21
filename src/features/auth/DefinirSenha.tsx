import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Aviso, Botao, Campo } from '@/components/ui';
import { mensagemDeErro } from '@/lib/erros';
import { supabase } from '@/lib/supabase';
import { useAuth } from './useAuth';
import { senhaValida } from './senha';
import { TelaPublica } from './TelaPublica';

export default function DefinirSenha() {
  const { t } = useTranslation();
  const { senhaDefinida, recarregar } = useAuth();
  const [senha, setSenha] = useState('');
  const [senha2, setSenha2] = useState('');
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setErro('');
    if (!senhaValida(senha)) return setErro(t('auth.senhaFraca'));
    if (senha !== senha2) return setErro(t('auth.senhasDiferentes'));
    setEnviando(true);
    const { error } = await supabase.auth.updateUser({ password: senha });
    if (error) { setEnviando(false); return setErro(mensagemDeErro(error)); }
    await recarregar().catch(() => undefined);
    setEnviando(false);
    senhaDefinida();
  }

  return (
    <TelaPublica titulo={t('auth.definirSenha')}>
      <form onSubmit={enviar} className="space-y-4">
        <Campo rotulo={t('auth.novaSenha')} type="password" required autoComplete="new-password" ajuda={t('auth.senhaFraca')} value={senha} onChange={(e) => setSenha(e.target.value)} />
        <Campo rotulo={t('auth.confirmarSenha')} type="password" required autoComplete="new-password" value={senha2} onChange={(e) => setSenha2(e.target.value)} />
        {erro && <Aviso tipo="erro">{erro}</Aviso>}
        <Botao type="submit" carregando={enviando} className="w-full">{t('auth.definirSenha')}</Botao>
      </form>
    </TelaPublica>
  );
}
