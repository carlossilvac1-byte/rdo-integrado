import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLiveQuery } from 'dexie-react-hooks';
import { ClipboardCopy, CloudUpload, Plus, Trash2, Users } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Aviso, Botao, Cartao, Selo } from '@/components/ui';
import { obterEfetivo, ultimoEfetivo } from '@/lib/dados';
import { agoraMs } from '@/lib/tempo';
import { bancoLocal, gravarCache, lerCache, type LinhaEfetivo } from '@/offline/db';
import { sincronizarAgora } from './sincronizarAgora';
import { somarEfetivo } from '@/lib/efetivo';

const CATEGORIAS = ['indireta', 'direta', 'equipamento'] as const;
type Categoria = (typeof CATEGORIAS)[number];

interface Props { org: string; obra: string; data: string; eu: string; editavel: boolean; verGeral: boolean }

/** Mão de obra direta/indireta e equipamentos do dia. Grava no aparelho e sobe pela fila. */
export function EfetivoDia({ org, obra, data, eu, editavel, verGeral }: Props) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const id = `${obra}|${data}`;
  const local = useLiveQuery(() => bancoLocal.efetivo.get(id), [id]);
  const servidor = useQuery({ queryKey: ['efetivo', obra, data], queryFn: () => obterEfetivo(obra, data) });
  const [ed, setEd] = useState<LinhaEfetivo[] | null>(null);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');

  const doServidor = (servidor.data ?? []).map((x) => ({ categoria: x.categoria, empresa: x.empresa, descricao: x.descricao, quantidade: x.quantidade, autor: x.autor_id }));
  const minhas: LinhaEfetivo[] = local?.linhas ?? doServidor.filter((x) => x.autor === eu);
  const todas = somarEfetivo([...doServidor.filter((x) => x.autor !== eu), ...minhas]);
  const exibidas = verGeral ? todas : somarEfetivo(minhas);
  const total = (c: Categoria) => exibidas.filter((x) => x.categoria === c).reduce((s, x) => s + x.quantidade, 0);
  const sugestoes = [...new Set(doServidor.map((x) => x.empresa))];

  async function copiarAnterior() {
    setErro(''); setAviso('');
    const lista = navigator.onLine ? (await ultimoEfetivo(obra, data, eu)).map((x) => ({ categoria: x.categoria, empresa: x.empresa, descricao: x.descricao, quantidade: x.quantidade })) : [];
    const base = lista.length ? lista : (await lerCache<LinhaEfetivo[]>(`efetivo_ultimo:${obra}`)) ?? [];
    if (!base.length) return setAviso(t('efet.semAnterior'));
    setEd(base.map((x) => ({ ...x })));
  }

  async function salvar() {
    if (!ed) return;
    setErro('');
    const linhas = ed.filter((l) => l.empresa.trim() || l.descricao.trim())
      .map((l) => ({ ...l, empresa: l.empresa.trim(), descricao: l.descricao.trim(), quantidade: Number(l.quantidade) }));
    if (linhas.some((l) => !l.empresa || !l.descricao || !Number.isInteger(l.quantidade) || l.quantidade < 1 || l.quantidade > 5000)) return setErro(t('efet.erroLinha'));
    await bancoLocal.efetivo.put({ id, org, obra_id: obra, data, linhas, status: 'pendente', atualizado_em: agoraMs() });
    if (linhas.length) await gravarCache(`efetivo_ultimo:${obra}`, linhas);
    setEd(null);
    if (navigator.onLine) void sincronizarAgora(qc).then(() => qc.invalidateQueries({ queryKey: ['efetivo', obra, data] }));
  }

  const setLinha = (i: number, p: Partial<LinhaEfetivo>) => setEd((x) => x && x.map((l, j) => (j === i ? { ...l, ...p } : l)));

  return (
    <Cartao titulo={t('efet.titulo')} acao={editavel && !ed && (
      <div className="flex flex-wrap gap-2">
        <Botao variante="secundario" icone={<ClipboardCopy className="h-4 w-4" />} onClick={() => void copiarAnterior()}>{t('efet.copiar')}</Botao>
        <Botao variante="secundario" icone={<Users className="h-4 w-4" />} onClick={() => setEd(minhas.length ? minhas.map((x) => ({ ...x })) : [{ categoria: 'direta', empresa: sugestoes[0] ?? '', descricao: '', quantidade: 1 }])}>
          {minhas.length ? t('efet.editarMeu') : t('efet.informar')}</Botao>
      </div>)}>
      {aviso && <Aviso>{aviso}</Aviso>}
      {!ed && (exibidas.length === 0 ? <p className="text-sm text-slate-500">{t('efet.vazio')}</p> : (
        <div className="space-y-3 text-sm" data-testid="efetivo-resumo">
          {verGeral && <p className="text-xs text-slate-500">{t('efet.somaTodos')}</p>}
          {CATEGORIAS.filter((c) => exibidas.some((x) => x.categoria === c)).map((c) => (
            <div key={c}>
              <div className="mb-1 flex justify-between text-xs font-semibold uppercase text-slate-500"><span>{t(`efet.cat.${c}`)}</span><span>{t('efet.total')}: {total(c)}</span></div>
              <ul className="divide-y divide-slate-100 rounded-lg bg-fundo px-3">
                {exibidas.filter((x) => x.categoria === c).map((x) => (
                  <li key={`${x.empresa}|${x.descricao}`} className="flex justify-between gap-2 py-1.5"><span className="min-w-0 truncate">{x.empresa} · {x.descricao}</span><b>{x.quantidade}</b></li>
                ))}
              </ul>
            </div>
          ))}
          <p className="text-right text-xs font-semibold text-marinho">{t('efet.totalMaoObra')}: {total('indireta') + total('direta')}</p>
          {local && local.status !== 'sincronizado' && (local.status === 'erro'
            ? <Selo cor="vermelho">{t('sync.erro')}: {local.erro}</Selo> : <Selo cor="amarelo"><CloudUpload className="mr-1 h-3 w-3" />{t('sync.naFila')}</Selo>)}
        </div>
      ))}
      {ed && (
        <div className="space-y-3">
          <datalist id="efet-empresas">{sugestoes.map((x) => <option key={x} value={x} />)}</datalist>
          {ed.map((l, i) => (
            <div key={i} className="grid grid-cols-[1fr_4.5rem_2.75rem] gap-2 rounded-lg bg-fundo p-2 sm:grid-cols-[9rem_8rem_1fr_4.5rem_2.75rem]" data-testid="linha-efetivo">
              <select aria-label={t('efet.categoria')} value={l.categoria} onChange={(e) => setLinha(i, { categoria: e.target.value as Categoria })}
                className="col-span-3 rounded-lg border-slate-300 text-sm sm:col-span-1">
                {CATEGORIAS.map((c) => <option key={c} value={c}>{t(`efet.cat.${c}`)}</option>)}
              </select>
              <input aria-label={t('efet.empresa')} placeholder={t('efet.empresa')} list="efet-empresas" maxLength={80} value={l.empresa}
                onChange={(e) => setLinha(i, { empresa: e.target.value })} className="col-span-3 rounded-lg border-slate-300 text-sm sm:col-span-1" />
              <input aria-label={l.categoria === 'equipamento' ? t('efet.descricao') : t('efet.funcao')} placeholder={l.categoria === 'equipamento' ? t('efet.descricao') : t('efet.funcao')}
                maxLength={120} value={l.descricao} onChange={(e) => setLinha(i, { descricao: e.target.value })} className="rounded-lg border-slate-300 text-sm" />
              <input aria-label={t('efet.qtd')} type="number" inputMode="numeric" min={1} max={5000} value={l.quantidade || ''}
                onChange={(e) => setLinha(i, { quantidade: Number(e.target.value) })} className="rounded-lg border-slate-300 text-sm" />
              <button type="button" aria-label={t('admin.remover')} onClick={() => setEd((x) => x && x.filter((_, j) => j !== i))}
                className="flex items-center justify-center rounded-lg text-red-600 hover:bg-red-50"><Trash2 className="h-4 w-4" /></button>
            </div>
          ))}
          <Botao variante="fantasma" icone={<Plus className="h-4 w-4" />}
            onClick={() => setEd((x) => [...(x ?? []), { categoria: x?.at(-1)?.categoria ?? 'direta', empresa: x?.at(-1)?.empresa ?? '', descricao: '', quantidade: 1 }])}>
            {t('efet.adicionar')}</Botao>
          {erro && <Aviso tipo="erro">{erro}</Aviso>}
          <div className="flex gap-2">
            <Botao onClick={() => void salvar()}>{t('app.salvar')}</Botao>
            <Botao variante="secundario" onClick={() => setEd(null)}>{t('app.cancelar')}</Botao>
          </div>
        </div>
      )}
    </Cartao>
  );
}
