import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, ClipboardList, CloudUpload, HardHat, Hourglass, Siren, TimerOff } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Aviso, Cartao, Selo } from '@/components/ui';
import { useAuth } from '@/features/auth/useAuth';
import { useCadastros } from '@/features/rdo/hooks';
import { corStatusRdo } from '@/features/rdo/status';
import { diasAtras, hojeIso, listarAreasDosRdos, listarRdos, numeroRdo } from '@/lib/dados';
import { useSync } from '@/offline/sync';
import { useOcorrencias } from '@/features/ocorrencias/hooks';
import { emAberto, vencida } from '@/lib/ocorrencias';
import { podeEmAlgumaObra } from '@/lib/permissions';
import { progressoAreas } from '@/features/relatorios/modelo';

function Indicador({ icone: I, rotulo, valor, cor = 'text-marinho' }: { icone: typeof ClipboardList; rotulo: string; valor: number | string; cor?: string }) {
  return (
    <div className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
      <I className={`h-5 w-5 ${cor}`} aria-hidden />
      <div className={`mt-2 text-2xl font-bold ${cor}`}>{valor}</div>
      <div className="text-xs font-medium text-slate-600">{rotulo}</div>
    </div>
  );
}

export default function Inicio() {
  const { t } = useTranslation();
  const { contexto, orgAtual } = useAuth();
  const { obras } = useCadastros();
  const sync = useSync();
  const hoje = hojeIso();
  const [desde] = useState(() => diasAtras(30));
  const rdos = useQuery({ queryKey: ['rdos', orgAtual, desde], queryFn: () => listarRdos(orgAtual!, desde), enabled: Boolean(orgAtual) });
  const ids = (rdos.data ?? []).map((r) => r.id);
  const ras = useQuery({ queryKey: ['rdo_areas', ids], queryFn: () => listarAreasDosRdos(ids), enabled: ids.length > 0 });

  const ativas = (obras.data ?? []).filter((o) => o.status === 'ativa');
  const doDia = (rdos.data ?? []).filter((r) => r.data === hoje);
  const pendValid = (ras.data ?? []).filter((a) => a.status === 'pendente_validacao').length;
  const devolvidas = (ras.data ?? []).filter((a) => a.status === 'devolvido').length;
  const oc = useOcorrencias();
  const verOc = podeEmAlgumaObra(contexto, orgAtual, 'registro.ver');
  const ocAbertas = oc.lista.filter(emAberto).length;
  const ocVencidas = oc.lista.filter((o) => vencida(o, hoje)).length;
  const abertosAntigos = (rdos.data ?? []).filter((r) => r.status === 'em_preenchimento' && r.data < hoje).length;

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-marinho">{t('inicio.ola', { nome: contexto.usuario?.nome || contexto.usuario?.email })}</h1>
      {sync.pendentes > 0 && (
        <Link to="/sincronizacao"><Aviso tipo={sync.estado === 'erro' ? 'erro' : 'info'}>{t('sync.pendentesAviso', { count: sync.pendentes })}</Aviso></Link>
      )}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Indicador icone={HardHat} rotulo={t('dash.obrasAtivas')} valor={ativas.length} />
        <Indicador icone={ClipboardList} rotulo={t('dash.rdosHoje')} valor={`${doDia.length}/${ativas.length}`} />
        <Indicador icone={Hourglass} rotulo={t('dash.pendentesValidacao')} valor={pendValid} cor="text-amber-600" />
        <Indicador icone={AlertTriangle} rotulo={t('dash.devolvidas')} valor={devolvidas} cor="text-red-600" />
        <Indicador icone={CheckCircle2} rotulo={t('dash.fechados30')} valor={(rdos.data ?? []).filter((r) => r.status === 'fechado').length} cor="text-green-700" />
        <Indicador icone={CloudUpload} rotulo={t('dash.naFila')} valor={sync.pendentes} cor={sync.pendentes ? 'text-amber-600' : 'text-marinho'} />
        {verOc && <Link to="/ocorrencias"><Indicador icone={Siren} rotulo={t('dash.ocAbertas')} valor={ocAbertas} cor="text-amber-600" /></Link>}
        {verOc && <Link to="/ocorrencias"><Indicador icone={TimerOff} rotulo={t('dash.ocVencidas')} valor={ocVencidas} cor={ocVencidas ? 'text-red-600' : 'text-marinho'} /></Link>}
      </div>
      {abertosAntigos > 0 && <Aviso tipo="erro">{t('dash.abertosAntigos', { count: abertosAntigos })}</Aviso>}

      <Cartao titulo={t('dash.hoje')}>
        {ativas.length === 0 ? <p className="text-sm text-slate-500">{t('rdo.semObras')}</p> : (
          <ul className="divide-y divide-slate-100">
            {ativas.map((o) => {
              const r = doDia.find((x) => x.obra_id === o.id);
              const as = (ras.data ?? []).filter((a) => a.rdo_id === r?.id);
              const pr = progressoAreas(as);
              return (
                <li key={o.id}>
                  <Link to={`/rdo/${o.id}/${hoje}`} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <div className="font-semibold text-marinho">{r ? numeroRdo(o.codigo, r.numero) : o.codigo}</div>
                      <div className="truncate text-sm text-slate-600">{o.nome}</div>
                      {r && <div className="mt-1 h-1.5 w-40 overflow-hidden rounded bg-slate-100"><div className="h-full bg-verde" style={{ width: `${pr.comAtividade ? (pr.aprovadas / pr.comAtividade) * 100 : 0}%` }} /></div>}
                    </div>
                    <div className="text-right">
                      <Selo cor={r ? corStatusRdo[r.status] : 'cinza'}>{r ? t(`rdo.status.${r.status}`) : t('rdo.naoAberto')}</Selo>
                      {r && <div className="mt-1 text-xs text-slate-500">{pr.comAtividade ? t('rdo.progresso', { n: pr.aprovadas, total: pr.comAtividade }) : t('rdo.nenhumaAtividade')}</div>}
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
