import { FileSpreadsheet, Upload } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Aviso, Botao, Cartao, Selecao } from '@/components/ui';
import { mensagemDeErro } from '@/lib/erros';
import type { Campo, Deteccao, Estrutura, Mapa } from '@/lib/listaConstrucao/mapear';
import type { Aba } from '@/lib/listaConstrucao/xlsx';
import { supabase } from '@/lib/supabase';

type Leitor = typeof import('@/lib/listaConstrucao/leitor');
interface Estado { arquivo: string; abas: Aba[]; aba: string; det: Deteccao | null; mapa: Mapa | null; fuso: string }

const fmt = (v: number | null, lng: string, casas = 2) => (v === null ? '-' : v.toLocaleString(lng, { maximumFractionDigits: casas }));

/** Importa a Lista de Construção (.xlsx): reconhece as colunas, mostra a prévia e grava (novas + atualizadas). */
export function ImportarListaConstrucao({ obra, existentes, fusoAtual, aoImportar }: {
  obra: string; existentes: string[]; fusoAtual: string | null; aoImportar: (msg: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const lng = i18n.language;
  const [leitor, setLeitor] = useState<Leitor | null>(null);
  const [est, setEst] = useState<Estado | null>(null);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);

  async function abrir(arquivo: File) {
    setErro(''); setEst(null); setOcupado(true);
    try {
      const l = leitor ?? (await import('@/lib/listaConstrucao/leitor'));
      setLeitor(l);
      const abas = l.lerXlsx(await arquivo.arrayBuffer());
      const nome = l.sugerirAba(abas) ?? abas[0]?.nome ?? '';
      const det = l.detectar(abas.find((a) => a.nome === nome)!);
      setEst({ arquivo: arquivo.name, abas, aba: nome, det, mapa: det?.mapa ?? null, fuso: fusoAtual ?? '23S' });
    } catch (e) {
      setErro(e instanceof Error && e.name === 'ErroPlanilha' ? e.message : e instanceof Error ? e.message : mensagemDeErro(e));
    }
    setOcupado(false);
  }

  function trocarAba(nome: string) {
    if (!est || !leitor) return;
    const det = leitor.detectar(est.abas.find((a) => a.nome === nome)!);
    setEst({ ...est, aba: nome, det, mapa: det?.mapa ?? null });
  }

  const aba = est?.abas.find((a) => a.nome === est.aba);
  const extracao = est && aba && est.det && est.mapa && leitor ? leitor.extrair(aba, est.det, est.mapa, est.fuso || null) : null;
  const nomes = new Set(existentes.map((x) => x.toUpperCase()));
  const lista: Estrutura[] = extracao?.estruturas ?? [];
  const atualizadas = lista.filter((x) => nomes.has(x.numero.toUpperCase())).length;
  const reconhecidas = est?.mapa ? Object.values(est.mapa).filter((v) => v !== null).length : 0;
  const extras = est?.det && est.mapa ? est.det.colunas.length - reconhecidas : 0;

  async function importar() {
    if (!lista.length) return;
    setOcupado(true); setErro('');
    const r = await supabase.rpc('importar_estruturas', { p_obra: obra, p_estruturas: lista.map((x) => { const c: Partial<Estrutura> = { ...x }; delete c.linha; return c; }) });
    setOcupado(false);
    if (r.error) return setErro(mensagemDeErro(r.error));
    const res = r.data as { inseridas: number; atualizadas: number };
    setEst(null);
    aoImportar(t('lista.importada', { novas: res.inseridas, atualizadas: res.atualizadas }));
  }

  return (
    <Cartao titulo={t('lista.titulo')}>
      <p className="mb-3 text-sm text-slate-600">{t('lista.explica')}</p>
      <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg bg-marinho px-4 text-sm font-semibold text-white hover:bg-marinho-600">
        <FileSpreadsheet className="h-4 w-4" aria-hidden /> {est ? t('lista.outroArquivo') : t('lista.escolher')}
        <input type="file" accept=".xlsx,.xlsm,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" data-testid="arquivo-lista"
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void abrir(f); }} />
      </label>
      {ocupado && !est && <p className="mt-2 text-sm text-slate-500">{t('lista.lendo')}</p>}
      {erro && <div className="mt-3"><Aviso tipo="erro">{erro}</Aviso></div>}

      {est && (
        <div className="mt-4 space-y-4">
          <p className="text-sm text-slate-600">{est.arquivo}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Selecao rotulo={t('lista.aba')} value={est.aba} onChange={(e) => trocarAba(e.target.value)}>
              {est.abas.map((a) => <option key={a.nome} value={a.nome}>{a.nome}</option>)}
            </Selecao>
            <Selecao rotulo={t('lista.fuso')} value={est.fuso} onChange={(e) => setEst({ ...est, fuso: e.target.value })}>
              <option value="">{t('lista.semFuso')}</option>
              {leitor?.FUSOS_BRASIL.map((f) => <option key={f} value={f}>{f}</option>)}
            </Selecao>
          </div>

          {!est.det ? <Aviso tipo="erro">{t('lista.naoAchou')}</Aviso> : <>
            <details className="rounded-lg bg-fundo p-3">
              <summary className="cursor-pointer text-sm font-semibold text-marinho">{t('lista.colunas', { n: reconhecidas, extras })}</summary>
              <p className="mt-2 text-xs text-slate-500">{t('lista.colunasExplica')}</p>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {leitor?.CAMPOS.map((c: Campo) => (
                  <Selecao key={c} rotulo={t(`lista.campo.${c}`)} value={est.mapa?.[c] ?? ''}
                    onChange={(e) => setEst({ ...est, mapa: { ...est.mapa!, [c]: e.target.value === '' ? null : Number(e.target.value) } })}>
                    <option value="">{c === 'numero' ? t('form.selecione') : t('lista.naoImportar')}</option>
                    {est.det!.colunas.map((col) => <option key={col.indice} value={col.indice}>{col.letra} · {col.rotulo.slice(0, 70)}</option>)}
                  </Selecao>
                ))}
              </div>
            </details>

            <Aviso>{t('lista.resumo', { total: lista.length, novas: lista.length - atualizadas, atualizadas })}</Aviso>
            {(extracao?.avisos.length ?? 0) > 0 && (
              <Aviso tipo="erro">
                <ul className="list-disc pl-4">{extracao!.avisos.slice(0, 8).map((a) => <li key={a}>{a}</li>)}</ul>
                {extracao!.avisos.length > 8 && <p>{t('lista.maisAvisos', { n: extracao!.avisos.length - 8 })}</p>}
              </Aviso>
            )}
            {lista.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs" data-testid="previa-lista">
                  <thead className="bg-fundo text-slate-600">
                    <tr>{['numero', 'tipo', 'progressiva_m', 'vao_vante_m', 'altura_util_m', 'altura_total_m', 'coordenadas'].map((c) => <th key={c} className="px-2 py-1.5 font-semibold">{t(`lista.campo.${c}`)}</th>)}</tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {lista.slice(0, 10).map((x) => (
                      <tr key={x.numero}>
                        <td className="px-2 py-1.5 font-semibold text-marinho">{x.numero}</td>
                        <td className="px-2 py-1.5">{x.tipo ?? '-'}</td>
                        <td className="px-2 py-1.5">{fmt(x.progressiva_m, lng)}</td>
                        <td className="px-2 py-1.5">{fmt(x.vao_vante_m, lng)}</td>
                        <td className="px-2 py-1.5">{fmt(x.altura_util_m, lng)}</td>
                        <td className="px-2 py-1.5">{fmt(x.altura_total_m, lng)}</td>
                        <td className="px-2 py-1.5">{x.latitude === null ? '-' : `${x.latitude.toFixed(5)}, ${x.longitude!.toFixed(5)}`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {lista.length > 10 && <p className="mt-1 text-xs text-slate-500">{t('lista.eMais', { n: lista.length - 10 })}</p>}
              </div>
            )}
            <Botao icone={<Upload className="h-4 w-4" />} carregando={ocupado} disabled={!lista.length || est.mapa?.numero === null} onClick={() => void importar()}>
              {t('lista.importar', { count: lista.length })}
            </Botao>
          </>}
        </div>
      )}
    </Cartao>
  );
}
