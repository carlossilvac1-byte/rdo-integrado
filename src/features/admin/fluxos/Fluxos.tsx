import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Aviso, Botao, Campo, Cartao, Modal, Selecao } from '@/components/ui';
import { useAuth } from '@/features/auth/useAuth';
import { useCadastros } from '@/features/rdo/hooks';
import { textoI18n } from '@/i18n';
import { mensagemDeErro } from '@/lib/erros';
import { FLUXO_PADRAO, type Fluxo, type ModoFluxo } from '@/lib/fluxos';
import { supabase } from '@/lib/supabase';

const MODOS: ModoFluxo[] = ['automatico', 'aprovacao', 'dupla'];
type Rascunho = { id?: string; area_id: string; obra_id: string | null; modo: ModoFluxo; prazo_envio: string; exige_observacao_sem_ocorrencia: boolean };

export default function Fluxos() {
  const { t, i18n } = useTranslation();
  const lng = i18n.language;
  const { orgAtual } = useAuth();
  const { obras, areas } = useCadastros();
  const qc = useQueryClient();
  const [edicao, setEdicao] = useState<Record<string, Rascunho>>({});
  const [excecao, setExcecao] = useState<Rascunho | null>(null);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const q = useQuery({ queryKey: ['admin-fluxos', orgAtual], enabled: Boolean(orgAtual), queryFn: async () => {
    const r = await supabase.from('fluxos_area').select('id,area_id,obra_id,modo,prazo_envio,exige_observacao_sem_ocorrencia').eq('organizacao_id', orgAtual!).is('excluido_em', null);
    if (r.error) throw r.error;
    return r.data as Fluxo[];
  } });
  const fluxos = q.data ?? [];
  const ativas = (areas.data ?? []).filter((a) => a.ativa);
  const rascunho = (areaId: string): Rascunho => {
    if (edicao[areaId]) return edicao[areaId]!;
    const f = fluxos.find((x) => x.area_id === areaId && x.obra_id === null);
    return { id: f?.id, area_id: areaId, obra_id: null, modo: f?.modo ?? FLUXO_PADRAO.modo, prazo_envio: f?.prazo_envio?.slice(0, 5) ?? '', exige_observacao_sem_ocorrencia: f?.exige_observacao_sem_ocorrencia ?? false };
  };
  const mudar = (areaId: string, p: Partial<Rascunho>) => setEdicao((e) => ({ ...e, [areaId]: { ...rascunho(areaId), ...p } }));
  const recarregar = async () => { await qc.invalidateQueries({ queryKey: ['admin-fluxos'] }); await qc.invalidateQueries({ queryKey: ['fluxos'] }); };

  async function gravar(r: Rascunho) {
    setErro(''); setAviso('');
    const corpo = { modo: r.modo, prazo_envio: r.prazo_envio || null, exige_observacao_sem_ocorrencia: r.exige_observacao_sem_ocorrencia };
    const res = r.id ? await supabase.from('fluxos_area').update(corpo).eq('id', r.id)
      : await supabase.from('fluxos_area').insert({ organizacao_id: orgAtual, area_id: r.area_id, obra_id: r.obra_id, ...corpo });
    if (res.error) { setErro(res.error.code === '23505' ? t('fluxo.excecaoRepetida') : mensagemDeErro(res.error)); return false; }
    setEdicao((e) => { const n = { ...e }; delete n[r.area_id]; return n; });
    setAviso(t('app.salvo'));
    await recarregar();
    return true;
  }

  async function removerExcecao(f: Fluxo) {
    const r = await supabase.from('fluxos_area').update({ excluido_em: new Date().toISOString() }).eq('id', f.id);
    if (r.error) return setErro(mensagemDeErro(r.error));
    await recarregar();
  }

  const excecoes = fluxos.filter((f) => f.obra_id !== null);
  const linhaModo = (r: Rascunho, aoMudar: (p: Partial<Rascunho>) => void) => <>
    <Selecao rotulo={t('fluxo.modoRotulo')} value={r.modo} onChange={(e) => aoMudar({ modo: e.target.value as ModoFluxo })}>
      {MODOS.map((m) => <option key={m} value={m}>{t(`fluxo.modo.${m}`)}</option>)}
    </Selecao>
    <Campo rotulo={t('fluxo.prazo')} type="time" value={r.prazo_envio} onChange={(e) => aoMudar({ prazo_envio: e.target.value })} />
    <label className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2">
      <input type="checkbox" checked={r.exige_observacao_sem_ocorrencia} onChange={(e) => aoMudar({ exige_observacao_sem_ocorrencia: e.target.checked })} />
      {t('fluxo.exigeObservacaoRotulo')}
    </label>
  </>;

  return (
    <div className="space-y-4">
      <Link to="/admin" className="inline-flex items-center gap-1 text-sm text-marinho"><ArrowLeft className="h-4 w-4" /> {t('menu.administracao')}</Link>
      <h1 className="text-2xl font-bold text-marinho">{t('admin.secoes.fluxos')}</h1>
      <Aviso>{t('fluxo.explica')}</Aviso>
      {erro && !excecao && <Aviso tipo="erro">{erro}</Aviso>}
      {aviso && <Aviso tipo="sucesso">{aviso}</Aviso>}
      <div className="space-y-3">
        {ativas.map((a) => {
          const r = rascunho(a.id);
          return (
            <Cartao key={a.id} titulo={textoI18n(a.nome_i18n, lng)} acao={<Botao variante="secundario" disabled={!edicao[a.id]} onClick={() => void gravar(r)}>{t('app.salvar')}</Botao>}>
              <div className="grid gap-3 sm:grid-cols-2" data-testid={`fluxo-${a.chave}`}>{linhaModo(r, (p) => mudar(a.id, p))}</div>
              <p className="mt-2 text-xs text-slate-500">{t(`fluxo.descricao.${r.modo}`)}</p>
            </Cartao>
          );
        })}
      </div>
      <Cartao titulo={t('fluxo.excecoes')} acao={<Botao variante="secundario" icone={<Plus className="h-4 w-4" />} onClick={() => { setErro(''); setExcecao({ area_id: ativas[0]?.id ?? '', obra_id: obras.data?.[0]?.id ?? '', modo: 'dupla', prazo_envio: '', exige_observacao_sem_ocorrencia: false }); }}>{t('fluxo.novaExcecao')}</Botao>}>
        {excecoes.length === 0 ? <p className="text-sm text-slate-500">{t('fluxo.semExcecoes')}</p> : (
          <ul className="divide-y divide-slate-100">
            {excecoes.map((f) => (
              <li key={f.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                <span><b>{obras.data?.find((o) => o.id === f.obra_id)?.codigo}</b> · {textoI18n(areas.data?.find((x) => x.id === f.area_id)?.nome_i18n, lng)} · {t(`fluxo.modo.${f.modo}`)}{f.prazo_envio ? ` · ${t('fluxo.ate', { hora: f.prazo_envio.slice(0, 5) })}` : ''}</span>
                <Botao variante="fantasma" aria-label={t('app.excluir')} icone={<Trash2 className="h-4 w-4" />} onClick={() => void removerExcecao(f)} />
              </li>
            ))}
          </ul>
        )}
      </Cartao>
      <Modal aberto={excecao !== null} titulo={t('fluxo.novaExcecao')} aoFechar={() => setExcecao(null)}
        rodape={<><Botao variante="secundario" onClick={() => setExcecao(null)}>{t('app.cancelar')}</Botao>
          <Botao onClick={() => void (async () => { if (excecao && await gravar(excecao)) setExcecao(null); })()}>{t('app.salvar')}</Botao></>}>
        {excecao && <div className="grid gap-3 sm:grid-cols-2">
          <Selecao rotulo={t('rel.obra')} value={excecao.obra_id ?? ''} onChange={(e) => setExcecao({ ...excecao, obra_id: e.target.value })}>
            {(obras.data ?? []).map((o) => <option key={o.id} value={o.id}>{o.codigo} - {o.nome}</option>)}
          </Selecao>
          <Selecao rotulo={t('oc.campo.area')} value={excecao.area_id} onChange={(e) => setExcecao({ ...excecao, area_id: e.target.value })}>
            {ativas.map((a) => <option key={a.id} value={a.id}>{textoI18n(a.nome_i18n, lng)}</option>)}
          </Selecao>
          {linhaModo(excecao, (p) => setExcecao({ ...excecao, ...p }))}
        </div>}
        {erro && <Aviso tipo="erro">{erro}</Aviso>}
      </Modal>
    </div>
  );
}
