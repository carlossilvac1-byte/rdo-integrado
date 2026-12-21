import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { AreaTexto, Aviso, Botao, Campo, Cartao, Selo } from '@/components/ui';
import { mensagemDeErro } from '@/lib/erros';
import { supabase } from '@/lib/supabase';
import { useAuth } from './useAuth';
import { TelaPublica } from './TelaPublica';

const corSituacao = { aguardando: 'amarelo', convite_enviado: 'azul', ativo: 'verde', bloqueado: 'vermelho', rejeitado: 'vermelho' } as const;

/** Tela de quem está logado mas ainda não tem organização ativa. */
export default function SolicitarAcesso() {
  const { t } = useTranslation();
  const { contexto, recarregar, sair } = useAuth();
  const [codigo, setCodigo] = useState('');
  const [mensagem, setMensagem] = useState('');
  const [erro, setErro] = useState('');
  const [ok, setOk] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [verificando, setVerificando] = useState(false);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setErro(''); setOk(false); setEnviando(true);
    const { error } = await supabase.rpc('solicitar_acesso', { p_slug: codigo.trim().toLowerCase(), p_mensagem: mensagem.trim() || null });
    setEnviando(false);
    if (error) return setErro(mensagemDeErro(error));
    setOk(true); setCodigo(''); setMensagem('');
    await recarregar().catch(() => undefined);
  }

  async function verificar() {
    setVerificando(true);
    await recarregar().catch(() => undefined);
    setVerificando(false);
  }

  return (
    <TelaPublica titulo={t('acesso.titulo')}>
      <div className="space-y-4">
        {contexto.organizacoes.length > 0 && (
          <Cartao titulo={t('acesso.seusPedidos')} acao={<Botao variante="fantasma" carregando={verificando} onClick={verificar}>{t('acesso.verificarNovamente')}</Botao>}>
            <ul className="divide-y divide-slate-100">
              {contexto.organizacoes.map((o) => (
                <li key={o.id} className="flex items-center justify-between py-2 text-sm">
                  <span className="font-medium">{o.nome}</span>
                  <Selo cor={corSituacao[o.status]}>{t(`acesso.situacao.${o.status}`)}</Selo>
                </li>
              ))}
            </ul>
          </Cartao>
        )}
        <Cartao>
          <form onSubmit={enviar} className="space-y-4">
            <p className="text-sm text-slate-600">{t('acesso.explicacao')}</p>
            <Campo rotulo={t('acesso.codigoOrg')} required pattern="[a-zA-Z0-9][a-zA-Z0-9\-]{2,40}" autoCapitalize="none" value={codigo} onChange={(e) => setCodigo(e.target.value)} />
            <AreaTexto rotulo={t('acesso.mensagem')} maxLength={500} value={mensagem} onChange={(e) => setMensagem(e.target.value)} />
            {erro && <Aviso tipo="erro">{erro}</Aviso>}
            {ok && <Aviso tipo="sucesso">{t('acesso.solicitado')}</Aviso>}
            <Botao type="submit" carregando={enviando} className="w-full">{t('acesso.solicitar')}</Botao>
          </form>
        </Cartao>
        <Botao variante="secundario" className="w-full" onClick={() => void sair()}>{t('app.sair')}</Botao>
      </div>
    </TelaPublica>
  );
}
