import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { SeletorIdioma } from '@/app/SeletorIdioma';
import { Aviso, Botao, Campo, Cartao } from '@/components/ui';
import { useAuth } from '@/features/auth/useAuth';
import { mensagemDeErro } from '@/lib/erros';
import { supabase } from '@/lib/supabase';

export default function Configuracoes() {
  const { t, i18n } = useTranslation();
  const { contexto, recarregar, sair } = useAuth();
  const [nome, setNome] = useState(contexto.usuario?.nome ?? '');
  const [msg, setMsg] = useState<{ tipo: 'sucesso' | 'erro'; texto: string } | null>(null);
  const [salvando, setSalvando] = useState(false);

  async function salvar(e: FormEvent) {
    e.preventDefault();
    setSalvando(true); setMsg(null);
    const { error } = await supabase.from('usuarios')
      .update({ nome: nome.trim(), idioma: i18n.language })
      .eq('id', contexto.usuario!.id);
    setSalvando(false);
    if (error) return setMsg({ tipo: 'erro', texto: mensagemDeErro(error) });
    setMsg({ tipo: 'sucesso', texto: t('config.salvo') });
    await recarregar().catch(() => undefined);
  }

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-marinho">{t('config.titulo')}</h1>
      <Cartao titulo={t('config.perfil')}>
        <form onSubmit={salvar} className="space-y-4">
          <Campo rotulo={t('auth.email')} value={contexto.usuario?.email ?? ''} disabled />
          <Campo rotulo={t('auth.nome')} required minLength={3} maxLength={200} value={nome} onChange={(e) => setNome(e.target.value)} />
          <div className="space-y-1">
            <span className="block text-sm font-medium text-slate-700">{t('config.idioma')}</span>
            <SeletorIdioma />
          </div>
          {msg && <Aviso tipo={msg.tipo}>{msg.texto}</Aviso>}
          <Botao type="submit" carregando={salvando}>{t('app.salvar')}</Botao>
        </form>
      </Cartao>
      <Botao variante="secundario" className="w-full md:hidden" onClick={() => void sair()}>{t('app.sair')}</Botao>
    </div>
  );
}
