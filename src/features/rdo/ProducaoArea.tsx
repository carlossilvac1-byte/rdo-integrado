import { useQueryClient } from '@tanstack/react-query';
import { CloudUpload, Plus, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { AreaTexto, Aviso, Botao, Campo, Cartao, Modal, Selecao, Selo } from '@/components/ui';
import { textoI18n } from '@/i18n';
import type { Estrutura } from '@/lib/dados';
import { fmtQtd, nomeAtividade, type Atividade, type LinhaProducao } from '@/lib/producao';
import { agoraMs } from '@/lib/tempo';
import { bancoLocal, type ProducaoLocal } from '@/offline/db';
import { sincronizarAgora } from './sincronizarAgora';

interface Props {
  org: string; obra: string; data: string; area: string;
  atividades: Atividade[]; estruturas: Estrutura[]; linhas: LinhaProducao[];
  torresLancadas: { atividade_id: string; estrutura_id: string }[];
  editavel: boolean;
}

interface Edicao { id: string; atividade_id: string; estrutura_id: string; quantidade: string; observacao: string; novo: boolean }

/** Produção do dia na área: grava no aparelho e sobe pela fila (funciona sem internet). */
export function ProducaoArea({ org, obra, data, area, atividades, estruturas, linhas, torresLancadas, editavel }: Props) {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const lng = i18n.language;
  const [ed, setEd] = useState<Edicao | null>(null);
  const [erro, setErro] = useState('');
  const daArea = atividades.filter((a) => a.area_id === area && a.ativa);

  const atv = (id: string) => atividades.find((a) => a.id === id);
  const torre = (id: string | null) => estruturas.find((e) => e.id === id)?.numero ?? '';
  const atual = ed ? atv(ed.atividade_id) : undefined;
  // Torres já lançadas nesta atividade (servidor + este dia), exceto o próprio lançamento
  const ocupadas = new Set([
    ...torresLancadas.filter((x) => x.atividade_id === ed?.atividade_id).map((x) => x.estrutura_id),
    ...linhas.filter((l) => l.atividade_id === ed?.atividade_id && l.id !== ed?.id && l.estrutura_id).map((l) => l.estrutura_id!),
  ]);
  if (ed && !ed.novo) { const proprio = linhas.find((l) => l.id === ed.id)?.estrutura_id; if (proprio) ocupadas.delete(proprio); }

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (!ed || !atual) return;
    setErro('');
    const qtd = atual.por_estrutura ? 1 : Number(ed.quantidade.replace(',', '.'));
    if (atual.por_estrutura && !ed.estrutura_id) return setErro(t('prod.erroTorre'));
    if (!atual.por_estrutura && !(qtd > 0)) return setErro(t('prod.erroQuantidade'));
    if (ed.estrutura_id && ocupadas.has(ed.estrutura_id)) return setErro(t('prod.erroTorreRepetida', { torre: torre(ed.estrutura_id) }));
    const existente = await bancoLocal.producao.get(ed.id);
    const agora = agoraMs();
    const reg: ProducaoLocal = {
      id: ed.id, org, obra_id: obra, data, area_id: area, atividade_id: atual.id,
      estrutura_id: ed.estrutura_id || null, quantidade: qtd, observacao: ed.observacao.trim(),
      status: 'pendente', no_servidor: existente?.no_servidor ?? !ed.novo,
      criado_em: existente?.criado_em ?? agora, atualizado_em: agora,
    };
    await bancoLocal.producao.put(reg);
    setEd(null);
    if (navigator.onLine) void sincronizarAgora(qc);
  }

  async function excluir(l: LinhaProducao) {
    const existente = await bancoLocal.producao.get(l.id);
    const agora = agoraMs();
    if (existente && !existente.no_servidor && existente.status !== 'sincronizado') await bancoLocal.producao.delete(l.id);
    else await bancoLocal.producao.put({
      ...(existente ?? { id: l.id, org, obra_id: obra, data, area_id: area, atividade_id: l.atividade_id, estrutura_id: l.estrutura_id,
        quantidade: l.quantidade, observacao: l.observacao ?? '', criado_em: agora }),
      status: 'pendente', excluir: true, no_servidor: true, atualizado_em: agora,
    } as ProducaoLocal);
    if (navigator.onLine) void sincronizarAgora(qc);
  }

  if (daArea.length === 0 && linhas.length === 0) return null;
  return (
    <Cartao titulo={t('prod.doDia')} acao={editavel && daArea.length > 0 && (
      <Botao variante="secundario" icone={<Plus className="h-4 w-4" />}
        onClick={() => { setErro(''); setEd({ id: crypto.randomUUID(), atividade_id: daArea[0]!.id, estrutura_id: '', quantidade: '', observacao: '', novo: true }); }}>
        {t('prod.lancar')}
      </Botao>)}>
      {linhas.length === 0 ? <p className="text-sm text-slate-500">{t('prod.semLancamentos')}</p> : (
        <ul className="divide-y divide-slate-100" data-testid="lista-producao">
          {linhas.map((l) => {
            const a = atv(l.atividade_id);
            return (
              <li key={l.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                <button type="button" disabled={!editavel} className="min-w-0 flex-1 text-left disabled:cursor-default"
                  onClick={() => { setErro(''); setEd({ id: l.id, atividade_id: l.atividade_id, estrutura_id: l.estrutura_id ?? '', quantidade: String(l.quantidade), observacao: l.observacao ?? '', novo: false }); }}>
                  <div className="font-medium text-marinho">{a ? nomeAtividade(a, textoI18n(a.nome_i18n, lng)) : '-'}</div>
                  <div className="text-slate-600">
                    {l.estrutura_id ? `${t('prod.torre')} ${torre(l.estrutura_id)}` : `${fmtQtd(l.quantidade, lng)} ${a?.unidade ?? ''}`}
                    {l.observacao ? ` · ${l.observacao}` : ''}
                  </div>
                  {l.local && l.local.status !== 'sincronizado' && (
                    <span className="mt-1 inline-flex">{l.local.status === 'erro'
                      ? <Selo cor="vermelho">{t('sync.erro')}: {l.local.erro}</Selo>
                      : <Selo cor="amarelo"><CloudUpload className="mr-1 h-3 w-3" />{t('sync.naFila')}</Selo>}</span>
                  )}
                </button>
                {editavel && <Botao variante="fantasma" aria-label={t('app.excluir')} icone={<Trash2 className="h-4 w-4" />} onClick={() => void excluir(l)} />}
              </li>
            );
          })}
        </ul>
      )}
      <Modal aberto={ed !== null} titulo={ed?.novo ? t('prod.lancar') : t('prod.editar')} aoFechar={() => setEd(null)}>
        <form onSubmit={salvar} className="space-y-3">
          <Selecao rotulo={t('prod.atividade')} value={ed?.atividade_id ?? ''} onChange={(e) => setEd((x) => x && { ...x, atividade_id: e.target.value, estrutura_id: '' })}>
            {daArea.map((a) => <option key={a.id} value={a.id}>{nomeAtividade(a, textoI18n(a.nome_i18n, lng))} ({a.unidade})</option>)}
          </Selecao>
          {atual?.por_estrutura ? (
            <Selecao rotulo={t('prod.torre')} required value={ed?.estrutura_id ?? ''} onChange={(e) => setEd((x) => x && { ...x, estrutura_id: e.target.value })}>
              <option value="">{t('form.selecione')}</option>
              {estruturas.map((s) => <option key={s.id} value={s.id} disabled={ocupadas.has(s.id)}>{s.numero}{ocupadas.has(s.id) ? ` · ${t('prod.jaLancada')}` : ''}</option>)}
            </Selecao>
          ) : <>
            <Campo rotulo={`${t('prod.quantidade')} (${atual?.unidade ?? ''})`} inputMode="decimal" required value={ed?.quantidade ?? ''}
              onChange={(e) => setEd((x) => x && { ...x, quantidade: e.target.value })} />
            <Selecao rotulo={`${t('prod.torre')} (${t('form.opcional')})`} value={ed?.estrutura_id ?? ''} onChange={(e) => setEd((x) => x && { ...x, estrutura_id: e.target.value })}>
              <option value="">-</option>
              {estruturas.map((s) => <option key={s.id} value={s.id}>{s.numero}</option>)}
            </Selecao>
          </>}
          <AreaTexto rotulo={`${t('area.observacao')} (${t('form.opcional')})`} maxLength={500} value={ed?.observacao ?? ''} onChange={(e) => setEd((x) => x && { ...x, observacao: e.target.value })} />
          {atual?.por_estrutura && estruturas.length === 0 && <Aviso tipo="erro">{t('prod.semTorres')}</Aviso>}
          {erro && <Aviso tipo="erro">{erro}</Aviso>}
          <div className="flex justify-end gap-2">
            <Botao type="button" variante="secundario" onClick={() => setEd(null)}>{t('app.cancelar')}</Botao>
            <Botao type="submit">{t('app.salvar')}</Botao>
          </div>
        </form>
      </Modal>
    </Cartao>
  );
}
