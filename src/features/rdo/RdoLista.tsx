import { useQuery } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Aviso, Botao, Campo, Cartao, Selecao, Selo } from '@/components/ui';
import { dataBr, diasAtras, hojeIso, listarAreasDosRdos, listarRdos, numeroRdo } from '@/lib/dados';
import { useCadastros } from './hooks';
import { corStatusRdo } from './status';
import { SITUACOES_RDO, corSituacaoRdo, situacaoRdo, type SituacaoRdo } from '@/lib/situacao';
import { progressoAreas } from '@/features/relatorios/modelo';

export default function RdoLista() {
  const { t, i18n } = useTranslation();
  const nav = useNavigate();
  const { org, obras } = useCadastros();
  const ativas = (obras.data ?? []).filter((o) => o.status === 'ativa');
  const [obra, setObra] = useState('');
  const [data, setData] = useState(hojeIso());
  const [desde] = useState(() => diasAtras(30));
  const rdos = useQuery({ queryKey: ['rdos', org, desde], queryFn: () => listarRdos(org!, desde), enabled: Boolean(org) });
  const areas = useQuery({ queryKey: ['rdo_areas', rdos.data?.map((r) => r.id)], queryFn: () => listarAreasDosRdos((rdos.data ?? []).map((r) => r.id)), enabled: Boolean(rdos.data?.length) });
  const obraSel = obra || ativas[0]?.id || '';
  const [qs, setQs] = useSearchParams();
  const filtro = SITUACOES_RDO.find((x) => x === qs.get('situacao'));
  const sit = (id: string, status: 'em_preenchimento' | 'consolidado' | 'fechado'): SituacaoRdo => situacaoRdo({ status }, (areas.data ?? []).filter((a) => a.rdo_id === id));
  const daObra = (rdos.data ?? []).filter((r) => !obra || r.obra_id === obra);
  const lista = daObra.filter((r) => !filtro || sit(r.id, r.status) === filtro);
  const codigo = (id: string) => obras.data?.find((o) => o.id === id)?.codigo ?? '';

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-marinho">{t('rdo.titulo')}</h1>
      <Cartao titulo={t('rdo.abrirDia')}>
        {ativas.length === 0 ? <p className="text-sm text-slate-500">{t('rdo.semObras')}</p> : (
          <form className="grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end"
            onSubmit={(e) => { e.preventDefault(); nav(`/rdo/${obraSel}/${data}`); }}>
            <Selecao rotulo={t('rdo.obra')} value={obraSel} onChange={(e) => setObra(e.target.value)}>
              {ativas.map((o) => <option key={o.id} value={o.id}>{o.codigo} — {o.nome}</option>)}
            </Selecao>
            <Campo rotulo={t('rdo.data')} type="date" max={hojeIso()} required value={data} onChange={(e) => setData(e.target.value)} />
            <Botao type="submit">{t('rdo.abrir')}</Botao>
          </form>
        )}
      </Cartao>
      <Cartao titulo={t('rdo.ultimos30')}>
        <div className="mb-2 flex flex-wrap gap-2" role="group" aria-label={t('app.filtros')}>
          {([undefined, ...SITUACOES_RDO] as const).map((x) => (
            <button key={x ?? 'todos'} type="button" aria-pressed={filtro === x} onClick={() => setQs(x ? { situacao: x } : {}, { replace: true })}
              className={`min-h-11 rounded-full px-3 text-sm font-medium ring-1 ring-inset ${filtro === x ? 'bg-marinho text-white ring-marinho' : 'bg-white text-slate-700 ring-slate-300'}`}>
              {x ? t(`dash.sit.${x}`) : t('app.todos')} ({x ? daObra.filter((r) => sit(r.id, r.status) === x).length : daObra.length})</button>))}
        </div>
        {rdos.error && <Aviso tipo="erro">{t('app.erroGenerico')}</Aviso>}
        {lista.length === 0 ? <p className="text-sm text-slate-500">{t('rdo.nenhum')}</p> : (
          <ul className="divide-y divide-slate-100">
            {lista.map((r) => {
              const as = (areas.data ?? []).filter((a) => a.rdo_id === r.id);
              const pr = progressoAreas(as);
              return (
                <li key={r.id}>
                  <Link to={`/rdo/${r.obra_id}/${r.data}`} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <div className="font-semibold text-marinho">{numeroRdo(codigo(r.obra_id), r.numero)}</div>
                      <div className="text-sm text-slate-600">{dataBr(r.data, i18n.language)} · {pr.comAtividade ? t('rdo.progresso', { n: pr.aprovadas, total: pr.comAtividade }) : t('rdo.nenhumaAtividade')}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      {r.status === 'em_preenchimento' ? <Selo cor={corSituacaoRdo[sit(r.id, r.status)]}>{t(`dash.sit.${sit(r.id, r.status)}`)}</Selo> : <Selo cor={corStatusRdo[r.status]}>{t(`rdo.status.${r.status}`)}{r.parcial ? ` · ${t('rdo.parcial')}` : ''}</Selo>}
                      <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden />
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Cartao>
    </div>
  );
}
