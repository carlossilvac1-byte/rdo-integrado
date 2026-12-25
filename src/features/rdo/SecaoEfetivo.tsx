import { useQueryClient } from '@tanstack/react-query';
import { ClipboardCopy, Minus, Plus, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Aviso, Botao } from '@/components/ui';
import { obterEfetivo, ultimoEfetivo } from '@/lib/dados';
import { chaveDia } from '@/lib/dia';
import { agoraMs } from '@/lib/tempo';
import { bancoLocal, gravarCache, lerCache, type LinhaEfetivo } from '@/offline/db';
import { agendarSincronizacao } from './sincronizarAgora';
import type { RdoCompleto } from './useRdoCompleto';

const CATEGORIAS = ['indireta', 'direta', 'equipamento'] as const;
type Categoria = (typeof CATEGORIAS)[number];
const chaveLinha = (l: LinhaEfetivo) => `${l.categoria}|${l.empresa.trim().toUpperCase()}|${l.descricao.trim().toUpperCase()}`;
const completa = (l: LinhaEfetivo) => Boolean(l.empresa.trim() && l.descricao.trim()) && Number.isInteger(l.quantidade) && l.quantidade >= 1 && l.quantidade <= 5000;
const campo = 'min-w-0 rounded-lg border-0 bg-white px-3 py-2.5 text-base ring-1 ring-inset ring-slate-300 focus:ring-2 focus:ring-marinho sm:text-sm';

/** Lista única do RDO: grava sozinha as linhas completas; as incompletas ficam na tela até serem preenchidas. */
export function SecaoEfetivo({ rc, editavel }: { rc: RdoCompleto; editavel: boolean }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const lista = useId();
  const [ed, setEd] = useState<{ linhas: LinhaEfetivo[]; base: number } | null>(null);
  const [aviso, setAviso] = useState('');
  const id = chaveDia(rc.obraId, rc.data);
  const linhas = ed?.linhas ?? rc.efetivo;
  const total = (c: Categoria) => linhas.filter((x) => x.categoria === c && completa(x)).reduce((s, x) => s + x.quantidade, 0);
  const empresas = [...new Set(linhas.map((x) => x.empresa).filter(Boolean))];
  const repetida = new Set(linhas.map(chaveLinha)).size !== linhas.length;
  const incompleta = linhas.some((l) => !completa(l));

  function mudar(novas: LinhaEfetivo[]) {
    const base = ed?.base ?? rc.rdo?.efetivo_revisao ?? 0;
    setEd({ linhas: novas, base });
    setAviso('');
    if (!rc.org) return;
    const vistas = new Set<string>();
    const validas = novas.filter((l) => completa(l) && !vistas.has(chaveLinha(l)) && vistas.add(chaveLinha(l)))
      .map((l) => ({ ...l, empresa: l.empresa.trim(), descricao: l.descricao.trim() }));
    const org = rc.org;
    void bancoLocal.transaction('rw', bancoLocal.efetivo, async () => {
      const a = await bancoLocal.efetivo.get(id);
      await bancoLocal.efetivo.put({ id, org, obra_id: rc.obraId, data: rc.data, linhas: validas, base: Math.max(a?.base ?? 0, base), revisao: a?.revisao,
        status: a?.status === 'conflito' ? 'conflito' : 'pendente', atualizado_em: Math.max(agoraMs(), (a?.atualizado_em ?? 0) + 1) });
    }).then(async () => {
      if (validas.length) await gravarCache(`efetivo_ultimo:${rc.obraId}`, { data: rc.data, linhas: validas });
      agendarSincronizacao(qc);
    });
  }
  const setLinha = (i: number, p: Partial<LinhaEfetivo>) => mudar(linhas.map((l, j) => (j === i ? { ...l, ...p } : l)));
  const adicionar = (categoria: Categoria) => {
    const ultima = linhas.filter((l) => l.categoria === categoria).at(-1) ?? linhas.at(-1);
    mudar([...linhas, { categoria, empresa: ultima?.empresa ?? '', descricao: '', quantidade: 1 }]);
  };

  async function copiarAnterior() {
    const limpar = (x: LinhaEfetivo): LinhaEfetivo => ({ categoria: x.categoria, empresa: x.empresa, descricao: x.descricao, quantidade: x.quantidade });
    let base = navigator.onLine ? (await ultimoEfetivo(rc.obraId, rc.data)).map(limpar) : [];
    if (!base.length) {
      const c = await lerCache<{ data: string; linhas: LinhaEfetivo[] } | LinhaEfetivo[]>(`efetivo_ultimo:${rc.obraId}`);
      base = (Array.isArray(c) ? c : c && c.data < rc.data ? c.linhas : []).map(limpar);
    }
    if (!base.length) return setAviso(t('efet.semAnterior'));
    const ja = new Set(linhas.map(chaveLinha));
    mudar([...linhas, ...base.filter((l) => !ja.has(chaveLinha(l)))]);
    setAviso(t('efet.copiado', { n: base.length }));
  }

  async function resolver(meu: boolean) {
    if (meu) await bancoLocal.efetivo.update(id, { status: 'pendente', base: rc.efLocal?.revisao ?? null, atualizado_em: agoraMs() });
    else { await bancoLocal.efetivo.delete(id); await obterEfetivo(rc.obraId, rc.data).catch(() => undefined); }
    setEd(null);
    await qc.invalidateQueries({ queryKey: ['efetivo'] });
    agendarSincronizacao(qc, 0);
  }

  return (
    <>
      {rc.efLocal?.status === 'conflito' && (
        <Aviso tipo="erro">
          <p>{t('efet.conflito')}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Botao variante="secundario" onClick={() => void resolver(true)}>{t('registro.manterMinha')}</Botao>
            <Botao variante="secundario" onClick={() => void resolver(false)}>{t('registro.usarServidor')}</Botao>
          </div>
        </Aviso>
      )}
      {rc.efLocal?.status === 'erro' && <Aviso tipo="erro">{t('sync.erro')}: {rc.efLocal.erro}</Aviso>}
      {editavel && <Botao variante="secundario" className="w-full sm:w-auto" icone={<ClipboardCopy className="h-4 w-4" />} onClick={() => void copiarAnterior()}>{t('efet.copiar')}</Botao>}
      {aviso && <Aviso>{aviso}</Aviso>}
      {repetida && <Aviso tipo="erro">{t('efet.repetida')}</Aviso>}
      {ed && incompleta && <p className="text-xs text-amber-700">{t('efet.incompleta')}</p>}
      <datalist id={lista}>{empresas.map((x) => <option key={x} value={x} />)}</datalist>
      {CATEGORIAS.map((c) => (
        <div key={c} data-testid={`efetivo-${c}`}>
          <div className="mb-2 flex items-center justify-between text-sm font-semibold text-marinho"><span>{t(`efet.cat.${c}`)}</span><span data-testid={`total-${c}`}>{total(c)}</span></div>
          <ul className="space-y-2">
            {linhas.map((l, i) => l.categoria !== c ? null : !editavel ? (
              <li key={i} className="flex justify-between gap-2 rounded-lg bg-fundo px-3 py-2 text-sm"><span className="min-w-0 truncate">{l.descricao} · {l.empresa}</span><b>{l.quantidade}</b></li>
            ) : (
              <li key={i} className="grid grid-cols-[1fr_auto] gap-2 rounded-lg bg-fundo p-2 sm:grid-cols-[1fr_10rem_auto]" data-testid="linha-efetivo">
                <input aria-label={c === 'equipamento' ? t('efet.descricao') : t('efet.funcao')} placeholder={c === 'equipamento' ? t('efet.descricao') : t('efet.funcao')} maxLength={120}
                  className={`${campo} col-span-2 sm:col-span-1`} value={l.descricao} onChange={(e) => setLinha(i, { descricao: e.target.value })} />
                <input aria-label={t('efet.empresa')} placeholder={t('efet.empresa')} list={lista} maxLength={80} className={campo} value={l.empresa} onChange={(e) => setLinha(i, { empresa: e.target.value })} />
                <div className="flex items-center gap-1">
                  <button type="button" aria-label={t('efet.menos')} disabled={l.quantidade <= 1} onClick={() => setLinha(i, { quantidade: Math.max(1, l.quantidade - 1) })} className="flex h-11 w-9 items-center justify-center rounded-lg bg-white ring-1 ring-inset ring-slate-300 disabled:opacity-40"><Minus className="h-4 w-4" /></button>
                  <input aria-label={t('efet.qtd')} type="number" inputMode="numeric" min={1} max={5000} className={`${campo} w-14 px-1 text-center`} value={l.quantidade || ''} onChange={(e) => setLinha(i, { quantidade: Math.trunc(Number(e.target.value)) })} />
                  <button type="button" aria-label={t('efet.mais')} onClick={() => setLinha(i, { quantidade: l.quantidade + 1 })} className="flex h-11 w-9 items-center justify-center rounded-lg bg-white ring-1 ring-inset ring-slate-300"><Plus className="h-4 w-4" /></button>
                  <button type="button" aria-label={t('admin.remover')} onClick={() => mudar(linhas.filter((_, j) => j !== i))} className="flex h-11 w-9 items-center justify-center rounded-lg text-red-600"><Trash2 className="h-4 w-4" /></button>
                </div>
              </li>
            ))}
          </ul>
          {editavel && <Botao variante="fantasma" icone={<Plus className="h-4 w-4" />} onClick={() => adicionar(c)}>{t(`efet.adicionarCat.${c}`)}</Botao>}
        </div>
      ))}
      <p className="text-right text-sm font-semibold text-marinho">{t('efet.totalMaoObra')}: {total('indireta') + total('direta')}</p>
    </>
  );
}
