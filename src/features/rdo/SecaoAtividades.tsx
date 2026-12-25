import { AlertTriangle, Camera, ChevronRight, CloudUpload, Copy, Plus, Share2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Aviso, Botao, Selo } from '@/components/ui';
import { textoI18n } from '@/i18n';
import type { RegistroDia } from '@/lib/dia';
import { faltasNucleo } from '@/lib/nucleo';
import { corSituacao, useTextosAtividade } from './textosAtividade';
import type { RdoCompleto } from './useRdoCompleto';

export function SecaoAtividades({ rc, editavel, aoNova, aoAbrir, aoDuplicar, aoCompartilhar }: {
  rc: RdoCompleto; editavel: boolean; aoNova: () => void; aoAbrir: (r: RegistroDia) => void; aoDuplicar: (r: RegistroDia) => void; aoCompartilhar: (r: RegistroDia) => void;
}) {
  const { t, i18n } = useTranslation();
  const tx = useTextosAtividade(rc);
  const conhecidas = new Set(rc.areasVisiveis.map((a) => a.id));
  const antigas = rc.producaoAntiga.filter((p) => conhecidas.has(p.area_id));
  return (
    <>
      {editavel && <Botao className="min-h-14 w-full bg-verde text-base hover:bg-verde/90" icone={<Plus className="h-5 w-5" />} onClick={aoNova} data-testid="nova-atividade">{t('atv.adicionar')}</Botao>}
      {!rc.registros.length && !antigas.length && <p className="text-sm text-slate-500">{t('atv.nenhuma')}</p>}
      {rc.areasVisiveis.map((a) => {
        const lista = rc.registros.filter((r) => r.area_id === a.id);
        const prod = antigas.filter((p) => p.area_id === a.id);
        if (!lista.length && !prod.length) return null;
        return (
          <div key={a.id} data-testid={`atividades-${a.chave}`}>
            <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">{tx.area(a.id)}</h3>
            <ul className="space-y-2">
              {lista.map((r) => {
                const st = r.local?.status;
                const nFotos = rc.anexos.filter((x) => x.registro_id === r.id).length + rc.fotos.filter((f) => f.registro_id === r.id).length;
                const falta = r.nucleo ? faltasNucleo(r.nucleo, rc.atividades.find((x) => x.id === r.nucleo!.atividade_id), r.area_id).length > 0 : false;
                const corpo = (
                  <>
                    <span className="min-w-0 flex-1 text-left">
                      <span className="block font-semibold text-marinho">{r.nucleo ? tx.titulo(r.nucleo) : textoI18n(rc.formularios.find((f) => f.versao?.id === r.versao)?.nome_i18n, i18n.language) || t('atv.registroAnterior')}</span>
                      {r.nucleo && <span className="block text-sm text-slate-600">{tx.detalhe(r.nucleo)}</span>}
                      <span className="mt-1 flex flex-wrap gap-1">
                        {r.nucleo?.situacao && <Selo cor={corSituacao[r.nucleo.situacao]}>{t(`atv.sit.${r.nucleo.situacao}`)}</Selo>}
                        {falta && <Selo cor="amarelo">{t('atv.incompleta')}</Selo>}
                        {nFotos > 0 && <Selo><Camera className="mr-1 h-3 w-3" />{nFotos}</Selo>}
                        {st === 'pendente' && <Selo cor="amarelo"><CloudUpload className="mr-1 h-3 w-3" />{t('sync.naFila')}</Selo>}
                        {st === 'erro' && <Selo cor="vermelho">{t('sync.erro')}</Selo>}
                        {st === 'conflito' && <Selo cor="vermelho"><AlertTriangle className="mr-1 h-3 w-3" />{t('sync.conflito')}</Selo>}
                      </span>
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
                  </>
                );
                const classe = 'flex min-w-0 flex-1 items-center gap-2 rounded-lg bg-fundo p-3';
                return (
                  <li key={r.id} className="flex items-stretch gap-1" data-testid="atividade">
                    {r.nucleo ? <button type="button" className={classe} onClick={() => aoAbrir(r)}>{corpo}</button>
                      : <Link className={classe} to={`/rdo/${rc.obraId}/${rc.data}/area/${r.area_id}/registro/${r.id}`}>{corpo}</Link>}
                    {r.nucleo && (
                      <span className="flex flex-col gap-1">
                        {editavel && rc.pode('registro.preencher', r.area_id) && <button type="button" aria-label={t('atv.duplicar')} title={t('atv.duplicar')} onClick={() => aoDuplicar(r)} className="flex min-h-11 w-11 flex-1 items-center justify-center rounded-lg bg-fundo text-marinho"><Copy className="h-4 w-4" /></button>}
                        <button type="button" aria-label={t('comp.registro')} title={t('comp.registro')} onClick={() => aoCompartilhar(r)} className="flex min-h-11 w-11 flex-1 items-center justify-center rounded-lg bg-fundo text-green-700"><Share2 className="h-4 w-4" /></button>
                      </span>
                    )}
                  </li>
                );
              })}
              {prod.map((p) => (
                <li key={p.id} className="rounded-lg bg-fundo p-3 text-sm">
                  <span className="font-semibold text-marinho">{tx.titulo({ atividade_id: p.atividade_id })}</span>
                  <span className="block text-slate-600">{tx.detalhe({ atividade_id: p.atividade_id, estrutura_id: p.estrutura_id ?? undefined, quantidade_executada: p.quantidade })}</span>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      {!editavel && !rc.areasPreencher.length && <Aviso>{t('atv.semPermissao')}</Aviso>}
    </>
  );
}
