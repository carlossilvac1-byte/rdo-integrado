import { useTranslation } from 'react-i18next';
import { TextoAuto } from '@/components/entradas';
import { useGravarDia } from './useGravarDia';
import type { RdoCompleto } from './useRdoCompleto';

export function SecaoComentarios({ rc, editavel }: { rc: RdoCompleto; editavel: boolean }) {
  const { t } = useTranslation();
  const gravar = useGravarDia(rc);
  const aberto = rc.editavel && (rc.verGeral || rc.pode('rdo.consolidar'));
  const blocos = rc.trechos.length ? rc.trechos.map((b) => ({ nome: b.nome, contratada: `comentario:${b.id}:contratada`, contratante: `comentario:${b.id}:contratante` }))
    : [{ nome: '', contratada: 'comentario_contratada', contratante: 'comentario_contratante' }];
  const campo = (rotulo: string, k: string) => aberto
    ? <TextoAuto rotulo={rotulo} linhas={3} valor={rc.dia[k] as string | undefined} aoMudar={(x) => gravar({ [k]: x || null })} />
    : rc.dia[k] ? <div className="text-sm"><b className="block text-slate-700">{rotulo}</b><p className="whitespace-pre-wrap">{String(rc.dia[k])}</p></div> : null;
  return (
    <>
      <TextoAuto rotulo={t('dia.observacoes')} linhas={3} disabled={!editavel} valor={rc.dia.observacoes_gerais as string | undefined} aoMudar={(x) => gravar({ observacoes_gerais: x || null })} />
      {blocos.map((b) => (
        <div key={b.contratada} className="space-y-4">
          {b.nome && <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">{b.nome}</h3>}
          {campo(t('coment.contratada'), b.contratada)}
          {campo(t('coment.contratante'), b.contratante)}
        </div>
      ))}
      {!aberto && rc.editavel && <p className="text-xs text-slate-500">{t('dia.comentariosQuem')}</p>}
    </>
  );
}
