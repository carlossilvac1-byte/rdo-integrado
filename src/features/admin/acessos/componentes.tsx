import { useQuery } from '@tanstack/react-query';
import { Mail, Plus, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Aviso, Botao, Campo, Cartao, Selecao } from '@/components/ui';
import { textoI18n } from '@/i18n';
import { listarAreas, listarObras, listarPerfis } from '@/lib/consultas';
import { mensagemDeErro } from '@/lib/erros';
import { supabase } from '@/lib/supabase';
import { vinculosParaEnvio, type VinculoForm } from './vinculos';

export function EditorVinculos({ org, valor, aoMudar }: { org: string; valor: VinculoForm[]; aoMudar: (v: VinculoForm[]) => void }) {
  const { t, i18n } = useTranslation();
  const obras = useQuery({ queryKey: ['obras', org], queryFn: () => listarObras(org) });
  const areas = useQuery({ queryKey: ['areas', org], queryFn: () => listarAreas(org) });
  const perfis = useQuery({ queryKey: ['perfis', org], queryFn: () => listarPerfis(org) });
  const operacionais = (perfis.data ?? []).filter((p) => p.chave !== 'admin_org');
  const mudar = (i: number, campo: keyof VinculoForm, v: string) => aoMudar(valor.map((x, j) => (j === i ? { ...x, [campo]: v } : x)));

  return (
    <div className="space-y-3">
      {valor.map((v, i) => (
        <div key={i} className="grid gap-2 rounded-lg bg-fundo p-3 sm:grid-cols-3">
          <Selecao rotulo={t('admin.acessos.obra')} value={v.obra_id} onChange={(e) => mudar(i, 'obra_id', e.target.value)}>
            <option value="">{t('admin.acessos.todasObras')}</option>
            {obras.data?.map((o) => <option key={o.id} value={o.id}>{o.codigo} — {o.nome}</option>)}
          </Selecao>
          <Selecao rotulo={t('admin.acessos.area')} value={v.area_id} onChange={(e) => mudar(i, 'area_id', e.target.value)}>
            <option value="">{t('admin.acessos.todasAreas')}</option>
            {areas.data?.map((a) => <option key={a.id} value={a.id}>{textoI18n(a.nome_i18n, i18n.language)}</option>)}
          </Selecao>
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <Selecao rotulo={t('admin.acessos.perfilOperacional')} required value={v.perfil_id} onChange={(e) => mudar(i, 'perfil_id', e.target.value)}>
                <option value="" disabled>—</option>
                {operacionais.map((p) => <option key={p.id} value={p.id}>{textoI18n(p.nome_i18n, i18n.language)}</option>)}
              </Selecao>
            </div>
            {valor.length > 1 && (
              <button type="button" aria-label="Remover" onClick={() => aoMudar(valor.filter((_, j) => j !== i))} className="mb-1 rounded p-2 text-red-600 hover:bg-red-50">
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      ))}
      <Botao type="button" variante="fantasma" icone={<Plus className="h-4 w-4" />} onClick={() => aoMudar([...valor, { obra_id: '', area_id: '', perfil_id: '' }])}>
        {t('admin.acessos.adicionarVinculo')}
      </Botao>
    </div>
  );
}

export function SeletorPerfilAdmin({ org, valor, aoMudar }: { org: string; valor: string; aoMudar: (v: string) => void }) {
  const { t, i18n } = useTranslation();
  const perfis = useQuery({ queryKey: ['perfis', org], queryFn: () => listarPerfis(org) });
  return (
    <Selecao rotulo={t('admin.acessos.perfilAdmin')} value={valor} onChange={(e) => aoMudar(e.target.value)}>
      <option value="">{t('admin.acessos.nenhumPerfilAdmin')}</option>
      {perfis.data?.filter((p) => p.chave === 'admin_org' || !p.sistema).map((p) => (
        <option key={p.id} value={p.id}>{textoI18n(p.nome_i18n, i18n.language)}</option>
      ))}
    </Selecao>
  );
}

export function Convidar({ org }: { org: string }) {
  const { t, i18n } = useTranslation();
  const [email, setEmail] = useState('');
  const [perfilOrg, setPerfilOrg] = useState('');
  const [vinculos, setVinculos] = useState<VinculoForm[]>([{ obra_id: '', area_id: '', perfil_id: '' }]);
  const [msg, setMsg] = useState<{ tipo: 'sucesso' | 'erro'; texto: string } | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setMsg(null); setEnviando(true);
    const { data, error } = await supabase.functions.invoke('convidar-usuario', {
      body: { organizacao_id: org, email: email.trim(), perfil_org_id: perfilOrg || null, vinculos: vinculosParaEnvio(vinculos), idioma: i18n.language },
    });
    setEnviando(false);
    if (error) {
      let texto = mensagemDeErro(error);
      try { const corpo = await (error as any).context?.json?.(); if (corpo?.erro) texto = corpo.erro; } catch { /* corpo indisponível */ }
      return setMsg({ tipo: 'erro', texto });
    }
    setMsg({ tipo: 'sucesso', texto: data?.situacao === 'usuario_existente' ? t('admin.acessos.usuarioExistente') : t('admin.acessos.conviteEnviado') });
    setEmail(''); setPerfilOrg(''); setVinculos([{ obra_id: '', area_id: '', perfil_id: '' }]);
  }

  return (
    <Cartao titulo={t('admin.acessos.convidar')}>
      <form onSubmit={enviar} className="space-y-4">
        <Campo rotulo={t('admin.acessos.emailConvidado')} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <SeletorPerfilAdmin org={org} valor={perfilOrg} aoMudar={setPerfilOrg} />
        <EditorVinculos org={org} valor={vinculos} aoMudar={setVinculos} />
        {msg && <Aviso tipo={msg.tipo}>{msg.texto}</Aviso>}
        <Botao type="submit" carregando={enviando} icone={<Mail className="h-4 w-4" />} disabled={vinculos.some((v) => !v.perfil_id)}>
          {t('admin.acessos.enviarConvite')}
        </Botao>
      </form>
    </Cartao>
  );
}

