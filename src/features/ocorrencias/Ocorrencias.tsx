import { AlertTriangle, CheckCircle2, ChevronRight, CloudUpload, Download, Plus, Search, Siren, UserCheck } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { Aviso, Botao, Cartao, Carregando, Selecao, Selo } from '@/components/ui';
import { useAuth } from '@/features/auth/useAuth';
import { useCadastros } from '@/features/rdo/hooks';
import { textoI18n } from '@/i18n';
import { dataBr, hojeIso } from '@/lib/dados';
import { csvOcorrencias, emAberto, indicadoresOcorrencias, ordenarPorUrgencia, vencida, type Ocorrencia } from '@/lib/ocorrencias';
import { podeEmAlgumaObra } from '@/lib/permissions';
import { corGravidade, corStatusOc } from './cores';
import { useOcorrencias } from './hooks';

type Filtro = 'abertas' | 'vencidas' | 'minhas' | 'concluida' | 'cancelada' | 'todas';


function Par({ icone: I, a, b, cor = 'text-marinho' }: { icone: typeof Siren; a: [string, string | number]; b: [string, string | number]; cor?: string }) {
  return (
    <div className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
      <I className={`h-5 w-5 ${cor}`} aria-hidden />
      <div className="mt-2 grid grid-cols-2 gap-2">
        <div><div className={`text-2xl font-bold ${cor}`}>{a[1]}</div><div className="text-xs font-medium text-slate-600">{a[0]}</div></div>
        <div><div className="text-2xl font-bold text-slate-700">{b[1]}</div><div className="text-xs font-medium text-slate-600">{b[0]}</div></div>
      </div>
    </div>
  );
}

export default function Ocorrencias() {
  const { t, i18n } = useTranslation();
  const nav = useNavigate();
  const lng = i18n.language;
  const { contexto, orgAtual } = useAuth();
  const { obras, areas } = useCadastros();
  const { lista, carregando, erro } = useOcorrencias();
  const [filtro, setFiltro] = useState<Filtro>('abertas');
  const [obra, setObra] = useState('');
  const [tipo, setTipo] = useState('');
  const [busca, setBusca] = useState('');
  const hoje = hojeIso();
  const eu = contexto.usuario?.id;

  if (carregando) return <Carregando texto={t('app.carregando')} />;
  const obraDe = (id: string) => obras.data?.find((o) => o.id === id);
  const areaDe = (id: string) => areas.data?.find((a) => a.id === id);
  const base = lista.filter((o) => (!obra || o.obra_id === obra) && (!tipo || o.tipo === tipo)
    && (!busca.trim() || `${o.titulo} ${o.descricao ?? ''} ${o.responsavel_nome ?? ''}`.toLowerCase().includes(busca.trim().toLowerCase())));
  const teste: Record<Filtro, (o: Ocorrencia) => boolean> = {
    abertas: emAberto, vencidas: (o) => vencida(o, hoje), minhas: (o) => emAberto(o) && o.responsavel_id === eu,
    concluida: (o) => o.status === 'concluida', cancelada: (o) => o.status === 'cancelada', todas: () => true,
  };
  const visiveis = ordenarPorUrgencia(base.filter(teste[filtro]), hoje);
  const k = indicadoresOcorrencias(base, hoje);
  const criticas = base.filter((o) => emAberto(o) && o.gravidade === 'critica').length;
  const minhas = base.filter(teste.minhas).length;

  function exportar() {
    const csv = csvOcorrencias(visiveis, (o) => [
      o.tipo === 'pendencia' ? t('oc.tipo.pendencia') : t('oc.tipo.ocorrencia'), obraDe(o.obra_id)?.codigo ?? '', textoI18n(areaDe(o.area_id)?.nome_i18n, lng),
      o.titulo, t(`oc.categoria.${o.categoria}`), t(`oc.gravidade.${o.gravidade}`), t(`oc.status.${o.status}`),
      dataBr(o.data_ocorrencia, lng), o.prazo ? dataBr(o.prazo, lng) : '', o.concluida_em ? dataBr(o.concluida_em, lng) : '',
      vencida(o, hoje) ? t('form.sim') : t('form.nao'), o.responsavel_nome ?? '', o.retorno ?? '',
    ], [t('oc.campo.tipo'), t('rel.obra'), t('oc.campo.area'), t('oc.campo.titulo'), t('oc.campo.categoria'), t('oc.campo.gravidade'), t('rel.status'),
      t('oc.campo.data'), t('oc.campo.prazo'), t('oc.campo.concluidaEm'), t('oc.vencida'), t('oc.campo.responsavelExterno'), t('oc.campo.retorno')]);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `ocorrencias_${hoje}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  const chips: [Filtro, number][] = [
    ['abertas', base.filter(emAberto).length], ['vencidas', k.vencidas], ['minhas', minhas],
    ['concluida', k.concluidas], ['cancelada', k.canceladas], ['todas', base.length],
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold text-marinho">{t('menu.ocorrencias')}</h1>
        <div className="flex gap-2">
          <Botao variante="secundario" icone={<Download className="h-4 w-4" />} disabled={visiveis.length === 0} onClick={exportar}>{t('app.exportarExcel')}</Botao>
          {podeEmAlgumaObra(contexto, orgAtual, 'registro.preencher') && (
            <Botao icone={<Plus className="h-4 w-4" />} onClick={() => nav('/ocorrencias/nova')}>{t('oc.nova')}</Botao>)}
        </div>
      </div>
      {Boolean(erro) && <Aviso tipo="erro">{t('app.semConexaoCache')}</Aviso>}

      <div className="grid gap-3 sm:grid-cols-3">
        <Par icone={Siren} cor="text-amber-600" a={[t('oc.kpi.emAberto'), k.abertas + k.emAndamento]} b={[t('oc.kpi.concluidas'), k.concluidas]} />
        <Par icone={AlertTriangle} cor="text-red-600" a={[t('oc.kpi.vencidas'), k.vencidas]} b={[t('oc.kpi.noPrazo'), k.noPrazoPct === null ? '-' : `${k.noPrazoPct}%`]} />
        <Par icone={UserCheck} a={[t('oc.kpi.criticas'), criticas]} b={[t('oc.kpi.minhas'), minhas]} />
      </div>

      <Cartao>
        <div className="grid gap-3 sm:grid-cols-3">
          <Selecao rotulo={t('rel.obra')} value={obra} onChange={(e) => setObra(e.target.value)}>
            <option value="">{t('app.todas')}</option>
            {(obras.data ?? []).map((o) => <option key={o.id} value={o.id}>{o.codigo} - {o.nome}</option>)}
          </Selecao>
          <Selecao rotulo={t('oc.campo.tipo')} value={tipo} onChange={(e) => setTipo(e.target.value)}>
            <option value="">{t('app.todos')}</option>
            <option value="ocorrencia">{t('oc.tipo.ocorrencia')}</option>
            <option value="pendencia">{t('oc.tipo.pendencia')}</option>
          </Selecao>
          <label className="block space-y-1">
            <span className="block text-sm font-medium text-slate-700">{t('app.buscar')}</span>
            <span className="relative block">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
              <input value={busca} onChange={(e) => setBusca(e.target.value)} className="block w-full rounded-lg border-0 py-2.5 pl-9 pr-3 text-sm ring-1 ring-inset ring-slate-300 focus:ring-2 focus:ring-marinho" />
            </span>
          </label>
        </div>
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label={t('app.filtros')}>
          {chips.map(([f, n]) => (
            <button key={f} onClick={() => setFiltro(f)} aria-pressed={filtro === f}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold ring-1 ${filtro === f ? 'bg-marinho text-white ring-marinho' : 'bg-white text-slate-700 ring-slate-300'}`}>
              {t(`oc.filtro.${f}`)} ({n})
            </button>
          ))}
        </div>
      </Cartao>

      {visiveis.length === 0 ? (
        <Cartao><p className="flex items-center gap-2 text-sm text-slate-500"><CheckCircle2 className="h-4 w-4" />{t('oc.nenhuma')}</p></Cartao>
      ) : (
        <ul className="space-y-2" data-testid="lista-ocorrencias">
          {visiveis.map((o) => {
            const venc = vencida(o, hoje);
            return (
              <li key={o.id}>
                <Link to={`/ocorrencias/${o.id}`} className={`flex items-center justify-between gap-3 rounded-xl bg-white p-4 shadow-sm ring-1 ${venc ? 'ring-red-300' : 'ring-slate-200'}`}>
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap gap-1">
                      <Selo cor={corStatusOc[o.status]}>{t(`oc.status.${o.status}`)}</Selo>
                      <Selo cor={corGravidade[o.gravidade]}>{t(`oc.gravidade.${o.gravidade}`)}</Selo>
                      <Selo>{t(`oc.tipo.${o.tipo}`)}</Selo>
                      {venc && <Selo cor="vermelho">{t('oc.vencida')}</Selo>}
                      {o.local && o.local.status !== 'sincronizado' && (o.local.status === 'pendente'
                        ? <Selo cor="amarelo"><CloudUpload className="mr-1 h-3 w-3" />{t('sync.naFila')}</Selo>
                        : <Selo cor="vermelho">{t(o.local.status === 'conflito' ? 'sync.conflito' : 'sync.erro')}</Selo>)}
                    </div>
                    <div className="truncate font-semibold text-marinho">{o.titulo}</div>
                    <div className="truncate text-xs text-slate-600">
                      {obraDe(o.obra_id)?.codigo} · {textoI18n(areaDe(o.area_id)?.nome_i18n, lng)} · {dataBr(o.data_ocorrencia, lng)}
                      {o.prazo ? ` · ${t('oc.campo.prazo')} ${dataBr(o.prazo, lng)}` : ''}
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
