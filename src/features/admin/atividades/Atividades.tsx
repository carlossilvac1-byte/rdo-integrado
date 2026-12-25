import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ListPlus, Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Aviso, Botao, Campo, Cartao, Modal, Selecao, Selo } from '@/components/ui';
import { useAuth } from '@/features/auth/useAuth';
import { useAtividades, useCadastros, useEstruturas } from '@/features/rdo/hooks';
import { textoI18n } from '@/i18n';
import { chaveDoRotulo } from '@/lib/esquema';
import { mensagemDeErro } from '@/lib/erros';
import { nomeAtividade, type Atividade, type Meta } from '@/lib/producao';
import { supabase } from '@/lib/supabase';

type Edicao = Partial<Atividade> & { nome_i18n: Record<string, string> };
type MetaRascunho = { quantidade: string; inicio: string; termino: string };

export default function Atividades() {
  const { t, i18n } = useTranslation();
  const lng = i18n.language;
  const { orgAtual } = useAuth();
  const { obras, areas } = useCadastros();
  const atividades = useAtividades();
  const qc = useQueryClient();
  const [ed, setEd] = useState<Edicao | null>(null);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [importando, setImportando] = useState(false);
  const [catalogo, setCatalogo] = useState('');
  const [obraEscolhida, setObra] = useState('');
  const [metasEd, setMetasEd] = useState<Record<string, MetaRascunho>>({});
  const obra = obraEscolhida || obras.data?.[0]?.id || '';
  const torres = useEstruturas(obra || undefined);
  const metas = useQuery({ queryKey: ['admin-metas', obra], enabled: Boolean(obra), queryFn: async () => {
    const r = await supabase.from('metas_producao').select('id,obra_id,atividade_id,quantidade_prevista,inicio,termino').eq('obra_id', obra).is('excluido_em', null);
    if (r.error) throw r.error;
    return r.data as Meta[];
  } });
  const recarregar = async () => { await qc.invalidateQueries({ queryKey: ['atividades'] }); await qc.invalidateQueries({ queryKey: ['admin-metas'] }); await qc.invalidateQueries({ queryKey: ['indicadores'] }); };

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (!ed) return;
    setErro('');
    const nome = Object.fromEntries(Object.entries(ed.nome_i18n).filter(([, v]) => v?.trim()));
    const corpo = { nome_i18n: nome, area_id: ed.area_id, unidade: ed.unidade?.trim(), por_estrutura: Boolean(ed.por_estrutura),
      grupo: ed.grupo?.trim().toUpperCase() || null, codigo: ed.codigo?.trim() || null };
    const r = ed.id ? await supabase.from('atividades').update(corpo).eq('id', ed.id)
      : await supabase.from('atividades').insert({ organizacao_id: orgAtual, chave: chaveDoRotulo(nome['pt-BR'] ?? ''), ordem: (atividades.data?.length ?? 0) + 1, ...corpo });
    if (r.error) return setErro(r.error.code === '23505' ? t('admin.areas.chaveRepetida') : mensagemDeErro(r.error));
    setEd(null); await recarregar();
  }

  async function importarCatalogo(qual: string) {
    setErro(''); setAviso('');
    const r = qual === 'lt' ? await supabase.rpc('importar_catalogo_lt', { p_org: orgAtual }) : await supabase.rpc('importar_catalogo', { p_org: orgAtual, p_catalogo: qual });
    if (r.error) return setErro(mensagemDeErro(r.error));
    setImportando(false);
    setAviso(t('prod.catalogoImportado', { count: Number(r.data) }));
    await recarregar();
  }

  async function alternar(a: Atividade) {
    const r = await supabase.from('atividades').update({ ativa: !a.ativa }).eq('id', a.id);
    if (r.error) return setErro(mensagemDeErro(r.error));
    await recarregar();
  }

  const metaDe = (id: string) => metas.data?.find((m) => m.atividade_id === id);
  const rascMeta = (id: string): MetaRascunho => metasEd[id] ?? { quantidade: metaDe(id) ? String(metaDe(id)!.quantidade_prevista) : '', inicio: metaDe(id)?.inicio ?? '', termino: metaDe(id)?.termino ?? '' };

  async function salvarMeta(a: Atividade) {
    setErro(''); setAviso('');
    const m = rascMeta(a.id); const atual = metaDe(a.id);
    const qtd = Number(m.quantidade.replace(',', '.'));
    if (m.inicio && m.termino && m.termino < m.inicio) return setErro(t('prod.erroDatasMeta'));
    const r = !m.quantidade.trim()
      ? (atual ? await supabase.from('metas_producao').update({ excluido_em: new Date().toISOString() }).eq('id', atual.id) : { error: null })
      : !(qtd > 0) ? { error: { message: t('prod.erroQuantidade') } }
      : atual ? await supabase.from('metas_producao').update({ quantidade_prevista: qtd, inicio: m.inicio || null, termino: m.termino || null }).eq('id', atual.id)
      : await supabase.from('metas_producao').insert({ organizacao_id: orgAtual, obra_id: obra, atividade_id: a.id, quantidade_prevista: qtd, inicio: m.inicio || null, termino: m.termino || null });
    if (r.error) return setErro(mensagemDeErro(r.error));
    setMetasEd((x) => { const n = { ...x }; delete n[a.id]; return n; });
    setAviso(t('app.salvo'));
    await recarregar();
  }

  const catalogos = [...new Set((atividades.data ?? []).map((a) => a.catalogo ?? ''))];
  const lista = (atividades.data ?? []).filter((a) => !catalogo || (a.catalogo ?? '') === (catalogo === '-' ? '' : catalogo));
  const nomeCatalogo = (c: string) => t(`prod.catalogos.${c || 'proprias'}`, { defaultValue: c });
  const nomeArea = (id?: string) => textoI18n(areas.data?.find((a) => a.id === id)?.nome_i18n, lng);
  return (
    <div className="space-y-4">
      <Link to="/admin" className="inline-flex items-center gap-1 text-sm text-marinho"><ArrowLeft className="h-4 w-4" /> {t('menu.administracao')}</Link>
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-bold text-marinho">{t('admin.secoes.atividades')}</h1>
        <div className="flex flex-wrap gap-2">
          <Botao variante="secundario" icone={<ListPlus className="h-4 w-4" />} onClick={() => { setErro(''); setImportando(true); }}>{t('prod.importarCatalogo')}</Botao>
          <Botao icone={<Plus className="h-4 w-4" />} onClick={() => { setErro(''); setEd({ nome_i18n: {}, area_id: areas.data?.[0]?.id, unidade: '', por_estrutura: false }); }}>{t('prod.novaAtividade')}</Botao>
        </div>
      </div>
      <Aviso>{t('prod.explicaAtividades')}</Aviso>
      {erro && !ed && <Aviso tipo="erro">{erro}</Aviso>}
      {aviso && <Aviso tipo="sucesso">{aviso}</Aviso>}
      <Cartao titulo={t('prod.catalogo')}>
        {catalogos.length > 1 && <div className="mb-3 max-w-sm"><Selecao rotulo={t('bloco.catalogo')} value={catalogo} onChange={(e) => setCatalogo(e.target.value)}><option value="">{t('app.todos')}</option>{catalogos.map((c) => <option key={c} value={c || '-'}>{nomeCatalogo(c)}</option>)}</Selecao></div>}
        <ul className="divide-y divide-slate-100">
          {lista.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div className="min-w-0">
                <div className="font-medium">{nomeAtividade(a, textoI18n(a.nome_i18n, lng))}</div>
                <div className="text-xs text-slate-500">{nomeArea(a.area_id)} · {a.unidade}{a.por_estrutura ? ` · ${t('prod.porTorre')}` : ''}</div>
              </div>
              <div className="flex items-center gap-1">
                <Selo cor={a.ativa ? 'verde' : 'cinza'}>{a.ativa ? t('admin.ativa') : t('admin.inativa')}</Selo>
                <Botao variante="fantasma" onClick={() => { setErro(''); setEd({ ...a }); }}>{t('admin.editar')}</Botao>
                <Botao variante="fantasma" onClick={() => void alternar(a)}>{a.ativa ? t('admin.desativar') : t('admin.ativar')}</Botao>
              </div>
            </li>
          ))}
        </ul>
      </Cartao>

      <Cartao titulo={t('prod.metas')}>
        <div className="mb-3 max-w-sm">
          <Selecao rotulo={t('rel.obra')} value={obra} onChange={(e) => { setObra(e.target.value); setMetasEd({}); }}>
            {(obras.data ?? []).map((o) => <option key={o.id} value={o.id}>{o.codigo} - {o.nome}</option>)}
          </Selecao>
        </div>
        <ul className="space-y-3">
          {lista.filter((a) => a.ativa).map((a) => {
            const m = rascMeta(a.id);
            const set = (p: Partial<MetaRascunho>) => setMetasEd((x) => ({ ...x, [a.id]: { ...m, ...p } }));
            return (
              <li key={a.id} className="rounded-lg bg-fundo p-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="font-medium text-marinho">{nomeAtividade(a, textoI18n(a.nome_i18n, lng))} ({a.unidade})</span>
                  <Botao variante="secundario" disabled={!metasEd[a.id]} onClick={() => void salvarMeta(a)}>{t('app.salvar')}</Botao>
                </div>
                <div className="grid gap-2 sm:grid-cols-3">
                  <Campo rotulo={t('prod.previsto')} inputMode="decimal" value={m.quantidade} onChange={(e) => set({ quantidade: e.target.value })}
                    ajuda={a.por_estrutura && !m.quantidade ? t('prod.semMetaUsaTorres', { n: torres.data?.length ?? 0 }) : undefined} />
                  <Campo rotulo={t('prod.inicio')} type="date" value={m.inicio} onChange={(e) => set({ inicio: e.target.value })} />
                  <Campo rotulo={t('prod.termino')} type="date" value={m.termino} onChange={(e) => set({ termino: e.target.value })} />
                </div>
              </li>
            );
          })}
        </ul>
      </Cartao>

      <Modal aberto={importando} titulo={t('prod.importarCatalogo')} aoFechar={() => setImportando(false)}>
        <p className="text-sm text-slate-600">{t('prod.importarExplica')}</p>
        {['construtora_lt', 'construtora_secc'].map((c) => <button key={c} type="button" className="min-h-12 w-full rounded-lg bg-fundo p-3 text-left font-medium text-marinho" onClick={() => void importarCatalogo(c)}>{nomeCatalogo(c)}</button>)}
        {erro && <Aviso tipo="erro">{erro}</Aviso>}
      </Modal>
      <Modal aberto={ed !== null} titulo={ed?.id ? t('prod.editarAtividade') : t('prod.novaAtividade')} aoFechar={() => setEd(null)}>
        <form onSubmit={salvar} className="space-y-3">
          <Campo rotulo={`${t('admin.nome')} (PT)`} required value={ed?.nome_i18n['pt-BR'] ?? ''} onChange={(e) => setEd((x) => x && { ...x, nome_i18n: { ...x.nome_i18n, 'pt-BR': e.target.value } })} />
          <Campo rotulo={`${t('admin.nome')} (ES)`} value={ed?.nome_i18n.es ?? ''} onChange={(e) => setEd((x) => x && { ...x, nome_i18n: { ...x.nome_i18n, es: e.target.value } })} />
          <Campo rotulo={`${t('admin.nome')} (EN)`} value={ed?.nome_i18n.en ?? ''} onChange={(e) => setEd((x) => x && { ...x, nome_i18n: { ...x.nome_i18n, en: e.target.value } })} />
          <Selecao rotulo={t('oc.campo.area')} value={ed?.area_id ?? ''} onChange={(e) => setEd((x) => x && { ...x, area_id: e.target.value })}>
            {(areas.data ?? []).map((a) => <option key={a.id} value={a.id}>{textoI18n(a.nome_i18n, lng)}</option>)}
          </Selecao>
          <div className="grid grid-cols-[6rem_1fr] gap-3">
            <Campo rotulo={t('prod.codigo')} maxLength={12} placeholder="5.1" value={ed?.codigo ?? ''} onChange={(e) => setEd((x) => x && { ...x, codigo: e.target.value })} />
            <Campo rotulo={t('prod.grupo')} maxLength={80} placeholder="FUNDAÇÕES | ESTAIADAS" value={ed?.grupo ?? ''} onChange={(e) => setEd((x) => x && { ...x, grupo: e.target.value })} />
          </div>
          <Campo rotulo={t('prod.unidade')} required maxLength={20} placeholder="km, m³, ha, torre" value={ed?.unidade ?? ''} onChange={(e) => setEd((x) => x && { ...x, unidade: e.target.value })} />
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={Boolean(ed?.por_estrutura)} onChange={(e) => setEd((x) => x && { ...x, por_estrutura: e.target.checked })} />
            {t('prod.porTorreExplica')}
          </label>
          {erro && <Aviso tipo="erro">{erro}</Aviso>}
          <div className="flex justify-end gap-2">
            <Botao type="button" variante="secundario" onClick={() => setEd(null)}>{t('app.cancelar')}</Botao>
            <Botao type="submit">{t('app.salvar')}</Botao>
          </div>
        </form>
      </Modal>
    </div>
  );
}
