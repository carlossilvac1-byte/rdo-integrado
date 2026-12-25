import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Pencil, Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { CampoLogo } from '@/components/CampoLogo';
import { Aviso, Botao, Campo, Cartao, Modal, Selo } from '@/components/ui';
import { useAuth } from '@/features/auth/useAuth';
import { obterEmpresas, type Empresa } from '@/lib/dados';
import { mensagemDeErro } from '@/lib/erros';
import { podeNaOrganizacao } from '@/lib/permissions';
import { supabase } from '@/lib/supabase';

/** Identidade visual: logomarca da organização e cadastro das construtoras com a logomarca de cada uma. */
export default function Marca() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { contexto, orgAtual, recarregar } = useAuth();
  const org = contexto.organizacoes.find((o) => o.id === orgAtual);
  const podeOrg = podeNaOrganizacao(contexto, orgAtual, 'admin.organizacao');
  const empresas = useQuery({ queryKey: ['empresas', orgAtual], queryFn: () => obterEmpresas(orgAtual!), enabled: Boolean(orgAtual) });
  const [ed, setEd] = useState<Partial<Empresa> | null>(null);
  const [erro, setErro] = useState('');
  if (!org) return null;

  async function salvarEmpresa(e: FormEvent) {
    e.preventDefault();
    if (!ed) return;
    setErro('');
    const corpo = { tipo: 'construtora', razao_social: ed.razao_social!.trim(), nome_fantasia: ed.nome_fantasia?.trim() || null, cnpj: ed.cnpj?.trim() || null, ativa: ed.ativa ?? true };
    const r = ed.id ? await supabase.from('empresas').update(corpo).eq('id', ed.id) : await supabase.from('empresas').insert({ ...corpo, organizacao_id: orgAtual });
    if (r.error) return setErro(r.error.code === '23505' ? t('marca.cnpjRepetido') : mensagemDeErro(r.error));
    setEd(null);
    await qc.invalidateQueries({ queryKey: ['empresas'] });
  }
  return (
    <div className="space-y-4">
      <Link to="/admin" className="inline-flex items-center gap-1 text-sm text-marinho"><ArrowLeft className="h-4 w-4" /> {t('menu.administracao')}</Link>
      <h1 className="text-2xl font-bold text-marinho">{t('admin.secoes.marca')}</h1>
      <Aviso>{t('marca.explica')}</Aviso>
      <Cartao titulo={org.nome}>
        {podeOrg ? <CampoLogo id="organizacao" rotulo={t('marca.daOrganizacao')} org={org.id} caminho={org.logo_path} aoSalvar={async (p) => {
          const r = await supabase.from('organizacoes').update({ logo_path: p }).eq('id', org.id).select('id');
          if (r.error) throw r.error;
          if (!r.data?.length) throw new Error(t('marca.semPermissao'));
          await recarregar();
        }} /> : <p className="text-sm text-slate-500">{t('marca.semPermissao')}</p>}
      </Cartao>
      <Cartao titulo={t('marca.construtoras')} acao={<Botao icone={<Plus className="h-4 w-4" />} onClick={() => { setErro(''); setEd({ ativa: true }); }}>{t('marca.novaConstrutora')}</Botao>}>
        {!(empresas.data ?? []).some((e) => e.tipo === 'construtora') && <p className="text-sm text-slate-500">{t('marca.semConstrutoras')}</p>}
        <ul className="grid gap-4 sm:grid-cols-2">
          {(empresas.data ?? []).filter((e) => e.tipo === 'construtora').map((e) => (
            <li key={e.id} className="space-y-3 rounded-lg bg-fundo p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0"><div className="font-semibold text-marinho">{e.nome_fantasia || e.razao_social}</div><div className="text-xs text-slate-500">{[e.nome_fantasia ? e.razao_social : '', e.cnpj].filter(Boolean).join(' · ')}</div></div>
                <span className="flex items-center gap-1">{!e.ativa && <Selo>{t('admin.inativa')}</Selo>}<Botao variante="fantasma" aria-label={`${t('admin.editar')} ${e.razao_social}`} icone={<Pencil className="h-4 w-4" />} onClick={() => { setErro(''); setEd(e); }} /></span>
              </div>
              <CampoLogo id={e.id} rotulo={t('marca.daConstrutora')} org={org.id} caminho={e.logo_path} aoSalvar={async (p) => {
                const r = await supabase.from('empresas').update({ logo_path: p }).eq('id', e.id).select('id');
                if (r.error) throw r.error;
                if (!r.data?.length) throw new Error(t('marca.semPermissao'));
                await qc.invalidateQueries({ queryKey: ['empresas'] });
              }} />
            </li>))}
        </ul>
      </Cartao>
      <Modal aberto={ed !== null} titulo={ed?.id ? t('marca.editarConstrutora') : t('marca.novaConstrutora')} aoFechar={() => setEd(null)}>
        {ed && <form onSubmit={salvarEmpresa} className="space-y-3">
          <Campo rotulo={t('marca.razaoSocial')} required minLength={2} maxLength={200} value={ed.razao_social ?? ''} onChange={(e) => setEd({ ...ed, razao_social: e.target.value })} />
          <Campo rotulo={`${t('marca.nomeFantasia')} (${t('form.opcional')})`} maxLength={120} value={ed.nome_fantasia ?? ''} onChange={(e) => setEd({ ...ed, nome_fantasia: e.target.value })} />
          <Campo rotulo={`CNPJ (${t('form.opcional')})`} maxLength={18} value={ed.cnpj ?? ''} onChange={(e) => setEd({ ...ed, cnpj: e.target.value })} />
          <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5 rounded" checked={ed.ativa ?? true} onChange={(e) => setEd({ ...ed, ativa: e.target.checked })} />{t('admin.ativa')}</label>
          {erro && <Aviso tipo="erro">{erro}</Aviso>}
          <div className="flex justify-end gap-2"><Botao type="button" variante="secundario" onClick={() => setEd(null)}>{t('app.cancelar')}</Botao><Botao type="submit">{t('app.salvar')}</Botao></div>
        </form>}
      </Modal>
    </div>
  );
}
