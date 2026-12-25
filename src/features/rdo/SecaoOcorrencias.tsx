import { CheckCircle2, ChevronRight, CloudUpload, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Botao, Selo } from '@/components/ui';
import { corGravidade, corStatusOc } from '@/features/ocorrencias/cores';
import { textoI18n } from '@/i18n';
import { useGravarDia } from './useGravarDia';
import type { RdoCompleto } from './useRdoCompleto';

/** Áreas sem ocorrência registrada nem declaração ficam como "não informado": silêncio não vira "não houve". */
export function SecaoOcorrencias({ rc, editavel, aoNova }: { rc: RdoCompleto; editavel: boolean; aoNova: () => void }) {
  const { t, i18n } = useTranslation();
  const gravar = useGravarDia(rc);
  const validas = rc.ocorrencias.filter((o) => o.status !== 'cancelada');
  const nome = (id: string) => textoI18n(rc.areasVisiveis.find((a) => a.id === id)?.nome_i18n, i18n.language);
  const sem = (a: string) => rc.dia[`sem_ocorrencia:${a}`] === true;
  const livres = rc.areasPreencher.filter((a) => !validas.some((o) => o.area_id === a.id));
  const todas = livres.length > 0 && livres.every((a) => sem(a.id));
  return (
    <>
      <ul className="space-y-2">
        {validas.filter((o) => rc.areasVisiveis.some((a) => a.id === o.area_id)).map((o) => (
          <li key={o.id}>
            <Link to={`/ocorrencias/${o.id}`} className="flex items-center gap-2 rounded-lg bg-fundo p-3">
              <span className="min-w-0 flex-1">
                <span className="block font-semibold text-marinho">{o.titulo}</span>
                <span className="block text-sm text-slate-600">{[nome(o.area_id), t(`oc.tipo.${o.tipo}`), rc.estruturas.find((e) => e.id === o.estrutura_id)?.numero].filter(Boolean).join(' · ')}</span>
                <span className="mt-1 flex flex-wrap gap-1">
                  <Selo cor={corStatusOc[o.status]}>{t(`oc.status.${o.status}`)}</Selo><Selo cor={corGravidade[o.gravidade]}>{t(`oc.gravidade.${o.gravidade}`)}</Selo>
                  {o.local && o.local.status !== 'sincronizado' && <Selo cor={o.local.status === 'pendente' ? 'amarelo' : 'vermelho'}><CloudUpload className="mr-1 h-3 w-3" />{t(o.local.status === 'pendente' ? 'sync.naFila' : 'sync.erro')}</Selo>}
                </span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
      {editavel && (
        <div className="flex flex-col gap-2 sm:flex-row">
          <Botao className="min-h-12 flex-1" icone={<Plus className="h-5 w-5" />} onClick={aoNova}>{t('dia.registrarOcorrencia')}</Botao>
          {livres.length > 0 && (
            <Botao className={`min-h-12 flex-1 ${todas ? 'bg-verde-50 ring-verde' : ''}`} variante="secundario" aria-pressed={todas} icone={<CheckCircle2 className={`h-5 w-5 ${todas ? 'text-verde' : ''}`} />}
              onClick={() => gravar(Object.fromEntries(livres.map((a) => [`sem_ocorrencia:${a.id}`, !todas])))}>{t('dia.naoHouve')}</Botao>)}
        </div>
      )}
      <ul className="divide-y divide-slate-100 text-sm" data-testid="declaracoes">
        {rc.areasVisiveis.map((a) => {
          const n = validas.filter((o) => o.area_id === a.id).length;
          const pode = editavel && !n && rc.areasPreencher.some((x) => x.id === a.id);
          const estado = n ? <Selo cor="amarelo">{t('dia.nOcorrencias', { count: n })}</Selo> : sem(a.id) ? <Selo cor="verde">{t('dia.semOcorrencia')}</Selo> : <Selo>{t('dia.naoInformado')}</Selo>;
          return (
            <li key={a.id} className="flex min-h-11 items-center justify-between gap-2">
              <span className="text-slate-700">{nome(a.id)}</span>
              {pode ? <button type="button" className="flex min-h-11 items-center gap-2" aria-label={t('dia.alternarArea', { area: nome(a.id) })} aria-pressed={sem(a.id)} onClick={() => gravar({ [`sem_ocorrencia:${a.id}`]: !sem(a.id) })}>{estado}</button> : estado}
            </li>
          );
        })}
      </ul>
    </>
  );
}
