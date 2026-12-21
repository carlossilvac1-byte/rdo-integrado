import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Aviso, Botao, Campo } from '@/components/ui';
import { mensagemDeErro } from '@/lib/erros';
import { supabase, urlDoApp } from '@/lib/supabase';
import { senhaValida } from './senha';
import { TelaPublica } from './TelaPublica';

export default function Cadastrar() {
  const { t, i18n } = useTranslation();
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [senha2, setSenha2] = useState('');
  const [erro, setErro] = useState('');
  const [feito, setFeito] = useState(false);
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setErro('');
    if (!senhaValida(senha)) return setErro(t('auth.senhaFraca'));
    if (senha !== senha2) return setErro(t('auth.senhasDiferentes'));
    setEnviando(true);
    const { error } = await supabase.auth.signUp({
      email: email.trim(),
      password: senha,
      options: { data: { nome: nome.trim(), idioma: i18n.language }, emailRedirectTo: urlDoApp() },
    });
    setEnviando(false);
    if (error) return setErro(mensagemDeErro(error));
    setFeito(true);
  }

  return (
    <TelaPublica titulo={t('auth.criarConta')}>
      {feito ? (
        <Aviso tipo="sucesso">{t('auth.verifiqueEmail')}</Aviso>
      ) : (
        <form onSubmit={enviar} className="space-y-4">
          <Aviso>{t('auth.avisoCadastro')}</Aviso>
          <Campo rotulo={t('auth.nome')} required minLength={3} maxLength={200} autoComplete="name" value={nome} onChange={(e) => setNome(e.target.value)} />
          <Campo rotulo={t('auth.email')} type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <Campo rotulo={t('auth.senha')} type="password" required autoComplete="new-password" ajuda={t('auth.senhaFraca')} value={senha} onChange={(e) => setSenha(e.target.value)} />
          <Campo rotulo={t('auth.confirmarSenha')} type="password" required autoComplete="new-password" value={senha2} onChange={(e) => setSenha2(e.target.value)} />
          {erro && <Aviso tipo="erro">{erro}</Aviso>}
          <Botao type="submit" carregando={enviando} className="w-full">{t('auth.cadastrar')}</Botao>
        </form>
      )}
      <p className="mt-6 text-center text-sm"><Link to="/entrar" className="text-marinho hover:underline">{t('auth.jaTemConta')}</Link></p>
    </TelaPublica>
  );
}
