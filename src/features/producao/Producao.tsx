import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Aviso, Botao, Cartao, Carregando, Selecao, Selo } from '@/components/ui';
import { useCadastros } from '@/features/rdo/hooks';
import { textoI18n } from '@/i18n';
import { dataBr, diasAtras, hojeIso } from '@/lib/dados';
import { csvIndicadores, fmtQtd, obterIndicadores, percentual, ritmo, type IndicadorAtividade } from '@/lib/producao';

const PERIODOS = [7, 30, 90, 365] as const;
const corRitmo = { adiantado: 'verde', no_ritmo: 'azul', atrasado: 'vermelho' } as const;

/** Barras diárias de uma atividade (um eixo, sem eixo duplo). */
function GraficoDiario({ serie, inicio, fim, unidade, lng }: { serie: { data: string; quantidade: number }[]; inicio: string; fim: string; unidade: string; lng: string }) {
  const dias: string[] = [];
  for (let d = new Date(`${inicio}T12:00:00Z`); d.toISOString().slice(0, 10) <= fim; d.setUTCDate(d.getUTCDate() + 1)) dias.push(d.toISOString().slice(0, 10));
  const valor = (d: string) => serie.find((s) => s.data === d)?.quantidade ?? 0;
  const max = Math.max(1, ...dias.map(valor));
  const W = 600, H = 150, base = H - 18, larg = W / dias.length;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-40 w-full" role="img" aria-label={`${unidade}`}>
      <line x1="0" x2={W} y1={base} y2={base} stroke="#e2e8f0" />
      <text x="2" y="10" fontSize="10" fill="#64748b">{fmtQtd(max, lng)} {unidade}</text>
      {dias.map((d, i) => {
        const v = valor(d); const h = (v / max) * (base - 16);
        return <rect key={d} x={i * larg + larg * 0.15} y={base - h} width={Math.max(1, larg * 0.7)} height={h} rx="1.5" fill="#0f9d8a"><title>{`${dataBr(d, lng)}: ${fmtQtd(v, lng)} ${unidade}`}</title></rect>;
      })}
      <text x="2" y={H - 4} fontSize="10" fill="#64748b">{dataBr(inicio, lng)}</text>
      <text x={W - 2} y={H - 4} fontSize="10" fill="#64748b" textAnchor="end">{dataBr(fim, lng)}</text>
    </svg>
  );
}

export default function Producao() {
  const { t, i18n } = useTranslation();
  const lng = i18n.language;
  const { obras } = useCadastros();
  const ativas = (obras.data ?? []).filter((o) => o.status === 'ativa');
  const [obraEscolhida, setObra] = useState('');
  const [dias, setDias] = useState<(typeof PERIODOS)[number]>(30);
  const [sel, setSel] = useState('');
  const obra = obraEscolhida || ativas[0]?.id || '';
  const fim = hojeIso();
  const [inicios] = useState(() => Object.fromEntries(PERIODOS.map((p) => [p, diasAtras(p - 1)])) as Record<number, string>);
  const inicio = inicios[dias]!;
  const q = useQuery({ queryKey: ['indicadores', obra, inicio, fim], queryFn: () => obterIndicadores(obra, inicio, fim), enabled: Boolean(obra) });

  if (obras.isLoading) return <Carregando texto={t('app.carregando')} />;
  const lista = (q.data?.atividades ?? []).filter((a) => a.previsto || a.realizado_total > 0);
  const escolhida = lista.find((a) => a.id === sel) ?? lista.find((a) => a.realizado_periodo > 0) ?? lista[0];
  const nome = (a: IndicadorAtividade) => textoI18n(a.nome_i18n, lng);

  function exportar() {
    const csv = csvIndicadores(lista, nome, [t('prod.atividade'), t('prod.unidade'), t('prod.previsto'), t('prod.previstoAteHoje'),
      t('prod.realizado'), t('prod.aprovado'), t('prod.noPeriodo'), '%']);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `producao_${ativas.find((o) => o.id === obra)?.codigo ?? ''}_${fim}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold text-marinho">{t('menu.producao')}</h1>
        <Botao variante="secundario" icone={<Download className="h-4 w-4" />} disabled={!lista.length} onClick={exportar}>{t('app.exportarExcel')}</Botao>
      </div>
      <Cartao>
        <div className="grid gap-3 sm:grid-cols-2">
          <Selecao rotulo={t('rel.obra')} value={obra} onChange={(e) => { setObra(e.target.value); setSel(''); }}>
            {ativas.map((o) => <option key={o.id} value={o.id}>{o.codigo} - {o.nome}</option>)}
          </Selecao>
          <Selecao rotulo={t('prod.periodo')} value={dias} onChange={(e) => setDias(Number(e.target.value) as (typeof PERIODOS)[number])}>
            {PERIODOS.map((p) => <option key={p} value={p}>{t('prod.ultimosDias', { n: p })}</option>)}
          </Selecao>
        </div>
      </Cartao>
      {ativas.length === 0 && <Aviso>{t('rdo.semObras')}</Aviso>}
      {q.isLoading && <Carregando texto={t('app.carregando')} />}
      {q.isError && <Aviso tipo="erro">{t('app.semConexaoCache')}</Aviso>}
      {q.data && lista.length === 0 && <Aviso>{t('prod.semDados')}</Aviso>}

      {escolhida && (
        <Cartao titulo={`${nome(escolhida)} · ${t('prod.porDia')}`}>
          <GraficoDiario serie={(q.data?.serie ?? []).filter((s) => s.atividade_id === escolhida.id)} inicio={inicio} fim={fim} unidade={escolhida.unidade} lng={lng} />
        </Cartao>
      )}

      <ul className="grid gap-3 sm:grid-cols-2" data-testid="lista-indicadores">
        {lista.map((a) => {
          const pct = percentual(a.realizado_total, a.previsto);
          const marca = a.previsto && a.previsto_ate_data !== null ? Math.min(100, (a.previsto_ate_data / a.previsto) * 100) : null;
          const r = ritmo(a);
          return (
            <li key={a.id}>
              <button type="button" onClick={() => setSel(a.id)} aria-pressed={escolhida?.id === a.id}
                className={`w-full rounded-xl bg-white p-4 text-left shadow-sm ring-1 ${escolhida?.id === a.id ? 'ring-marinho' : 'ring-slate-200'}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="font-semibold text-marinho">{nome(a)}</div>
                  {r && <Selo cor={corRitmo[r]}>{t(`prod.ritmo.${r}`)}</Selo>}
                </div>
                <div className="mt-2 flex items-baseline gap-1">
                  <span className="text-2xl font-bold text-marinho">{fmtQtd(a.realizado_total, lng)}</span>
                  <span className="text-sm text-slate-600">/ {fmtQtd(a.previsto, lng)} {a.unidade}</span>
                  {pct !== null && <span className="ml-auto text-sm font-semibold text-slate-700">{pct}%</span>}
                </div>
                <div className="relative mt-2 h-2 overflow-hidden rounded bg-slate-100">
                  <div className="h-full bg-verde" style={{ width: `${Math.min(100, pct ?? 0)}%` }} />
                  {marca !== null && <div className="absolute inset-y-0 w-0.5 bg-marinho" style={{ left: `${marca}%` }} title={t('prod.previstoAteHoje')} />}
                </div>
                <dl className="mt-2 grid grid-cols-3 gap-1 text-xs text-slate-600">
                  <div><dt>{t('prod.aprovado')}</dt><dd className="font-semibold text-slate-800">{fmtQtd(a.aprovado_total, lng)}</dd></div>
                  <div><dt>{t('prod.noPeriodo')}</dt><dd className="font-semibold text-slate-800">{fmtQtd(a.realizado_periodo, lng)}</dd></div>
                  <div><dt>{t('prod.previstoAteHoje')}</dt><dd className="font-semibold text-slate-800">{fmtQtd(a.previsto_ate_data, lng)}</dd></div>
                </dl>
                {!a.previsto && <p className="mt-1 text-xs text-amber-700">{t('prod.semMeta')}</p>}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
