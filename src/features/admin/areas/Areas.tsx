import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowLeft, ArrowUp, Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Aviso, Botao, Campo, Cartao, Modal, Selo } from '@/components/ui';
import { useAuth } from '@/features/auth/useAuth';
import { textoI18n } from '@/i18n';
import { chaveDoRotulo } from '@/lib/esquema';
import { mensagemDeErro } from '@/lib/erros';
import { supabase } from '@/lib/supabase';

interface AreaAdm { id: string; chave: string; nome_i18n: Record<string, string>; descricao_i18n: Record<string, string>; icone: string; ordem: number; ativa: boolean }

export default function Areas() {
  const { t, i18n } = useTranslation();
  const { orgAtual } = useAuth();
  const qc = useQueryClient();
  const [edicao, setEdicao] = useState<Partial<AreaAdm> | null>(null);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const q = useQuery({
    queryKey: ['admin-areas', orgAtual], enabled: Boolean(orgAtual),
    queryFn: async () => {
      const r = await supabase.from('areas').select('id,chave,nome_i18n,descricao_i18n,icone,ordem,ativa').eq('organizacao_id', orgAtual!).is('excluido_em', null).order('ordem');
      if (r.error) throw r.error;
      return r.data as AreaAdm[];
    },
  });
  const recarregar = async () => { await qc.invalidateQueries({ queryKey: ['admin-areas'] }); await qc.invalidateQueries({ queryKey: ['areas'] }); };

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (!edicao) return;
    setOcupado(true); setErro('');
    const nome = Object.fromEntries(Object.entries(edicao.nome_i18n ?? {}).filter(([, v]) => v?.trim()));
    const desc = Object.fromEntries(Object.entries(edicao.descricao_i18n ?? {}).filter(([, v]) => v?.trim()));
    const r = edicao.id
      ? await supabase.from('areas').update({ nome_i18n: nome, descricao_i18n: desc }).eq('id', edicao.id)
      : await supabase.from('areas').insert({ organizacao_id: orgAtual, chave: chaveDoRotulo(nome['pt-BR'] ?? ''), nome_i18n: nome, descricao_i18n: desc,
          ordem: (q.data?.length ?? 0) + 1 });
    setOcupado(false);
    if (r.error) return setErro(r.error.code === '23505' ? t('admin.areas.chaveRepetida') : mensagemDeErro(r.error));
    setEdicao(null); await recarregar();
  }

  async function mover(i: number, d: -1 | 1) {
    const l = q.data!; const a = l[i]!; const b = l[i + d]!;
    await supabase.from('areas').update({ ordem: b.ordem }).eq('id', a.id);
    await supabase.from('areas').update({ ordem: a.ordem }).eq('id', b.id);
    await recarregar();
  }

  async function alternar(a: AreaAdm) {
    const r = await supabase.from('areas').update({ ativa: !a.ativa }).eq('id', a.id);
    if (r.error) return setErro(mensagemDeErro(r.error));
    await recarregar();
  }

  const setNome = (lng: string, v: string) => setEdicao((e) => ({ ...e, nome_i18n: { ...(e?.nome_i18n ?? {}), [lng]: v } }));
  const setDesc = (lng: string, v: string) => setEdicao((e) => ({ ...e, descricao_i18n: { ...(e?.descricao_i18n ?? {}), [lng]: v } }));

  return (
    <div className="space-y-4">
      <Link to="/admin" className="inline-flex items-center gap-1 text-sm text-marinho"><ArrowLeft className="h-4 w-4" /> {t('menu.administracao')}</Link>
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-bold text-marinho">{t('admin.secoes.areas')}</h1>
        <Botao icone={<Plus className="h-4 w-4" />} onClick={() => { setErro(''); setEdicao({ nome_i18n: {}, descricao_i18n: {} }); }}>{t('admin.areas.nova')}</Botao>
      </div>
      <Aviso>{t('admin.areas.explica')}</Aviso>
      {erro && !edicao && <Aviso tipo="erro">{erro}</Aviso>}
      <Cartao>
        <ul className="divide-y divide-slate-100">
          {q.data?.map((a, i) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div className="min-w-0">
                <div className="font-medium">{textoI18n(a.nome_i18n, i18n.language)}</div>
                <div className="text-xs text-slate-500">{a.chave}</div>
              </div>
              <div className="flex items-center gap-1">
                <Selo cor={a.ativa ? 'verde' : 'cinza'}>{a.ativa ? t('admin.ativa') : t('admin.inativa')}</Selo>
                <Botao variante="fantasma" aria-label={t('admin.subir')} disabled={i === 0} icone={<ArrowUp className="h-4 w-4" />} onClick={() => void mover(i, -1)} />
                <Botao variante="fantasma" aria-label={t('admin.descer')} disabled={i === q.data.length - 1} icone={<ArrowDown className="h-4 w-4" />} onClick={() => void mover(i, 1)} />
                <Botao variante="fantasma" onClick={() => { setErro(''); setEdicao(a); }}>{t('admin.editar')}</Botao>
                <Botao variante="fantasma" onClick={() => void alternar(a)}>{a.ativa ? t('admin.desativar') : t('admin.ativar')}</Botao>
              </div>
            </li>
          ))}
        </ul>
      </Cartao>
      <Modal aberto={edicao !== null} titulo={edicao?.id ? t('admin.areas.editar') : t('admin.areas.nova')} aoFechar={() => setEdicao(null)}>
        <form onSubmit={salvar} className="space-y-3">
          <Campo rotulo={`${t('admin.nome')} (PT)`} required value={edicao?.nome_i18n?.['pt-BR'] ?? ''} onChange={(e) => setNome('pt-BR', e.target.value)} />
          <Campo rotulo={`${t('admin.nome')} (ES)`} value={edicao?.nome_i18n?.es ?? ''} onChange={(e) => setNome('es', e.target.value)} />
          <Campo rotulo={`${t('admin.nome')} (EN)`} value={edicao?.nome_i18n?.en ?? ''} onChange={(e) => setNome('en', e.target.value)} />
          <Campo rotulo={`${t('admin.descricao')} (PT)`} value={edicao?.descricao_i18n?.['pt-BR'] ?? ''} onChange={(e) => setDesc('pt-BR', e.target.value)} />
          {!edicao?.id && edicao?.nome_i18n?.['pt-BR'] && <p className="text-xs text-slate-500">{t('admin.chave')}: {chaveDoRotulo(edicao.nome_i18n['pt-BR'])}</p>}
          {erro && <Aviso tipo="erro">{erro}</Aviso>}
          <div className="flex justify-end gap-2">
            <Botao type="button" variante="secundario" onClick={() => setEdicao(null)}>{t('app.cancelar')}</Botao>
            <Botao type="submit" carregando={ocupado}>{t('app.salvar')}</Botao>
          </div>
        </form>
      </Modal>
    </div>
  );
}
