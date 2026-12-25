import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, ChevronRight, ClipboardPen, Hourglass, PencilLine, Siren, TimerOff, Undo2, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Aviso, Cartao, Selecao, Selo } from '@/components/ui';
import { useAuth } from '@/features/auth/useAuth';
import { useOcorrencias } from '@/features/ocorrencias/hooks';
import { useCadastros } from '@/features/rdo/hooks';
import { progressoAreas } from '@/features/relatorios/modelo';
import { textoI18n } from '@/i18n';
import { diasAtras, hojeIso, listarAreasDosRdos, listarRdos, numeroRdo } from '@/lib/dados';
import { emAberto, vencida } from '@/lib/ocorrencias';
import { podeEmAlgumaObra, podeNaArea } from '@/lib/permissions';
import { fmtQtd, obterIndicadores, percentual } from '@/lib/producao';
import { corSituacaoRdo, situacaoRdo, type SituacaoRdo } from '@/lib/situacao';
import { useSync } from '@/offline/sync';

function Indicador({ icone: I, rotulo, valor, cor, para }: { icone: LucideIcon; rotulo: string; valor: number; cor: string; para: string }) {
  return (
    <Link to={para} className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200 hover:ring-marinho/40">
      <span className="flex items-center justify-between"><I className={`h-5 w-5 ${valor ? cor : 'text-slate-400'}`} aria-hidden /><span className={`text-2xl font-bold ${valor ? cor : 'text-slate-400'}`}>{valor}</span></span>
      <span className="mt-1 block text-xs font-medium text-slate-600">{rotulo}</span>
    </Link>
  );
}

export default function Inicio() {
  const { t, i18n } = useTranslation();
  const lng = i18n.language;
  const { contexto, orgAtual } = useAuth();
  const { obras } = useCadastros();
  const sync = useSync();
  const hoje = hojeIso();
  const [desde] = useState(() => diasAtras(30));
  const [obraProd, setObraProd] = useState('');
  const rdos = useQuery({ queryKey: ['rdos', orgAtual, desde], queryFn: () => listarRdos(orgAtual!, desde), enabled: Boolean(orgAtual) });
  const ids = (rdos.data ?? []).map((r) => r.id);
  const ras = useQuery({ queryKey: ['rdo_areas', ids], queryFn: () => listarAreasDosRdos(ids), enabled: ids.length > 0 });
  const oc = useOcorrencias();

  const ativas = (obras.data ?? []).filter((o) => o.status === 'ativa');
  const areasDe = (id: string) => (ras.data ?? []).filter((a) => a.rdo_id === id);
  const conta = (s: SituacaoRdo) => (rdos.data ?? []).filter((r) => situacaoRdo(r, areasDe(r.id)) === s).length;
  const doDia = (rdos.data ?? []).filter((r) => r.data === hoje);
  const verOc = podeEmAlgumaObra(contexto, orgAtual, 'registro.ver');
  const abertosAntigos = (rdos.data ?? []).filter((r) => r.status === 'em_preenchimento' && r.data < hoje).length;
  const obra = obraProd || ativas[0]?.id || '';
  const prod = useQuery({ queryKey: ['indicadores', obra, 'inicio', hoje], queryFn: () => obterIndicadores(obra, diasAtras(6), hoje), enabled: Boolean(obra) });
  const linhas = (prod.data?.atividades ?? []).map((a) => ({ a, hoje: (prod.data?.serie ?? []).filter((s) => s.atividade_id === a.id && s.data === hoje).reduce((x, s) => x + s.quantidade, 0) }))
    .filter((l) => l.a.realizado_periodo > 0).sort((x, y) => y.hoje - x.hoje).slice(0, 8);

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-marinho">{t('inicio.ola', { nome: contexto.usuario?.nome || contexto.usuario?.email })}</h1>
      {sync.pendentes > 0 && <Link to="/sincronizacao" className="block"><Aviso tipo={sync.estado === 'erro' ? 'erro' : 'info'}>{t('sync.pendentesAviso', { count: sync.pendentes })}</Aviso></Link>}

      <section aria-label={t('dash.hoje')} className="space-y-2">
        {ativas.length === 0 && <Aviso>{t('rdo.semObras')}</Aviso>}
        {ativas.map((o) => {
          const r = doDia.find((x) => x.obra_id === o.id);
          const as = r ? areasDe(r.id) : [];
          const pr = progressoAreas(as);
          const preenche = podeNaArea(contexto, orgAtual, o.id, null, 'registro.preencher') || contexto.vinculos.some((v) => v.organizacao_id === orgAtual && (!v.obra_id || v.obra_id === o.id) && v.permissoes.includes('registro.preencher'));
          const s = r && situacaoRdo(r, as);
          return (
            <Link key={o.id} to={`/rdo/${o.id}/${hoje}`} className="flex items-center gap-3 rounded-xl bg-marinho p-4 text-white shadow-sm hover:bg-marinho-600" data-testid="rdo-hoje">
              <ClipboardPen className="h-7 w-7 shrink-0" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block font-bold">{t(preenche ? (r ? 'dash.continuarHoje' : 'dash.iniciarHoje') : 'dash.verHoje')}</span>
                <span className="block truncate text-sm text-white/80">{r ? numeroRdo(o.codigo, r.numero) : o.codigo} · {o.nome}</span>
                {pr.comAtividade > 0 && <span className="block text-xs text-white/80">{t('rdo.progresso', { n: pr.aprovadas, total: pr.comAtividade })}</span>}
              </span>
              {s && <Selo cor={corSituacaoRdo[s]}>{t(`dash.sit.${s}`)}</Selo>}
              <ChevronRight className="h-5 w-5 shrink-0" aria-hidden />
            </Link>
          );
        })}
      </section>

      <h2 className="pt-1 text-sm font-semibold text-slate-600">{t('dash.trintaDias')}</h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6" data-testid="indicadores">
        <Indicador icone={PencilLine} rotulo={t('dash.sit.pendente')} valor={conta('pendente')} cor="text-marinho" para="/rdos?situacao=pendente" />
        <Indicador icone={Hourglass} rotulo={t('dash.sit.enviado')} valor={conta('enviado')} cor="text-amber-600" para="/rdos?situacao=enviado" />
        <Indicador icone={Undo2} rotulo={t('dash.sit.devolvido')} valor={conta('devolvido')} cor="text-red-600" para="/rdos?situacao=devolvido" />
        <Indicador icone={CheckCircle2} rotulo={t('dash.sit.aprovado')} valor={conta('aprovado')} cor="text-green-700" para="/rdos?situacao=aprovado" />
        {verOc && <Indicador icone={Siren} rotulo={t('dash.ocAbertas')} valor={oc.lista.filter(emAberto).length} cor="text-amber-600" para="/ocorrencias" />}
        {verOc && <Indicador icone={TimerOff} rotulo={t('dash.ocVencidas')} valor={oc.lista.filter((o) => vencida(o, hoje)).length} cor="text-red-600" para="/ocorrencias" />}
      </div>
      {abertosAntigos > 0 && <Link to="/rdos?situacao=pendente" className="block"><Aviso tipo="erro">{t('dash.abertosAntigos', { count: abertosAntigos })}</Aviso></Link>}

      {obra && (
        <Cartao titulo={t('dash.producao')} acao={<Link to="/producao" className="text-sm font-medium text-marinho underline">{t('dash.verTudo')}</Link>}>
          {ativas.length > 1 && <div className="mb-3 max-w-sm"><Selecao rotulo={t('rel.obra')} value={obra} onChange={(e) => setObraProd(e.target.value)}>{ativas.map((o) => <option key={o.id} value={o.id}>{o.codigo} - {o.nome}</option>)}</Selecao></div>}
          {linhas.length === 0 ? <p className="text-sm text-slate-500">{t('dash.semProducao')}</p> : (
            <table className="w-full text-sm" data-testid="producao-diaria">
              <thead><tr className="text-left text-xs text-slate-500"><th className="pb-1 font-medium">{t('prod.atividade')}</th><th className="pb-1 text-right font-medium">{t('dash.hojeCurto')}</th><th className="pb-1 text-right font-medium">{t('dash.seteDias')}</th><th className="pb-1 text-right font-medium">{t('dash.acumulado')}</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {linhas.map(({ a, hoje: h }) => {
                  const p = percentual(a.realizado_total, a.previsto);
                  return <tr key={a.id}><td className="py-2 pr-2">{textoI18n(a.nome_i18n, lng)} <span className="text-xs text-slate-500">({a.unidade})</span></td><td className="text-right font-semibold text-marinho">{fmtQtd(h, lng)}</td><td className="text-right">{fmtQtd(a.realizado_periodo, lng)}</td><td className="text-right">{fmtQtd(a.realizado_total, lng)}{p !== null && <span className="text-xs text-slate-500"> ({p}%)</span>}</td></tr>;
                })}
              </tbody>
            </table>)}
        </Cartao>)}
    </div>
  );
}
