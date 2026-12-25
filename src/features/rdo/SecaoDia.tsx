import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { NumeroAuto, Opcoes, TextoAuto } from '@/components/entradas';
import { Aviso, Botao, Campo } from '@/components/ui';
import { hojeIso } from '@/lib/dados';
import { resolverConflitoDia } from '@/lib/dia';
import { agendarSincronizacao } from './sincronizarAgora';
import { useGravarDia } from './useGravarDia';
import type { RdoCompleto } from './useRdoCompleto';

const CLIMAS = ['bom', 'nublado', 'chuva', 'chuva_forte'] as const;
const CONDICOES = ['praticavel', 'parcial', 'impraticavel'] as const;

/** Outra pessoa mudou os mesmos campos enquanto este aparelho editava. */
export function ConflitoDia({ rc }: { rc: RdoCompleto }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const l = rc.diaLocal;
  if (l?.status === 'erro') return <Aviso tipo="erro">{t('sync.erro')}: {l.erro}</Aviso>;
  if (l?.status !== 'conflito') return null;
  const resolver = (meu: boolean) => void resolverConflitoDia(l.id, meu).then(() => agendarSincronizacao(qc, 0));
  return (
    <Aviso tipo="erro">
      <p>{t('dia.conflito')}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Botao variante="secundario" onClick={() => resolver(true)}>{t('registro.manterMinha')}</Botao>
        <Botao variante="secundario" onClick={() => resolver(false)}>{t('registro.usarServidor')}</Botao>
      </div>
    </Aviso>
  );
}

export function SecaoDia({ rc, editavel }: { rc: RdoCompleto; editavel: boolean }) {
  const { t } = useTranslation();
  const nav = useNavigate();
  const gravar = useGravarDia(rc);
  const v = rc.dia;
  const clima = CLIMAS.map((c) => ({ valor: c, texto: t(`cond.clima.${c}`) }));
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo rotulo={t('rdo.data')} type="date" max={hojeIso()} value={rc.data} onChange={(e) => e.target.value && nav(`/rdo/${rc.obraId}/${e.target.value}`)} />
        <TextoAuto rotulo={t('dia.horario')} disabled={!editavel} max={60} placeholder={rc.obra?.horario_trabalho ?? '07:00 - 17:00'} valor={v.horario_trabalho as string | undefined}
          aoMudar={(x) => gravar({ horario_trabalho: x || null })} />
      </div>
      <Opcoes rotulo={t('cond.manha')} disabled={!editavel} valor={v.clima_manha as (typeof CLIMAS)[number] | undefined} opcoes={clima} aoMudar={(x) => gravar({ clima_manha: x ?? null })} />
      <Opcoes rotulo={t('cond.tarde')} disabled={!editavel} valor={v.clima_tarde as (typeof CLIMAS)[number] | undefined} opcoes={clima} aoMudar={(x) => gravar({ clima_tarde: x ?? null })} />
      <Opcoes rotulo={t('cond.condicao')} disabled={!editavel} valor={v.condicao as (typeof CONDICOES)[number] | undefined}
        opcoes={CONDICOES.map((c) => ({ valor: c, texto: t(`cond.condicaoOp.${c}`) }))} aoMudar={(x) => gravar({ condicao: x ?? null })} />
      <NumeroAuto rotulo={t('cond.pluviometriaMm')} max={1000} disabled={!editavel} valor={v.pluviometria_mm as number | undefined}
        aoMudar={(x) => gravar({ pluviometria_mm: x === undefined ? null : Math.min(1000, Math.max(0, x)) })} />
    </>
  );
}
