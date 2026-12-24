import { useQueryClient } from '@tanstack/react-query';
import { CloudSun, CloudUpload } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { AreaTexto, Aviso, Botao, Campo, Cartao, Selecao, Selo } from '@/components/ui';
import { agoraMs } from '@/lib/tempo';
import { bancoLocal, type CondicoesDados, type CondicoesLocal } from '@/offline/db';
import { sincronizarAgora } from './sincronizarAgora';

const CLIMAS = ['bom', 'nublado', 'chuva', 'chuva_forte'] as const;
const CONDICOES = ['praticavel', 'parcial', 'impraticavel'] as const;
const condicoesVazias: CondicoesDados = { clima_manha: '', clima_tarde: '', condicao: '', efetivo: null, pluviometria_mm: null, observacao: '' };

interface Props {
  org: string; obra: string; data: string; area: string;
  atual: CondicoesDados | null;      // local (pendente) ou do servidor
  local: CondicoesLocal | undefined;
  editavel: boolean;
}

/** Clima, praticabilidade e efetivo do fiscal no dia. Grava no aparelho e sobe pela fila. */
export function CondicoesDia({ org, obra, data, area, atual, local, editavel }: Props) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [ed, setEd] = useState<CondicoesDados | null>(null);
  const [erro, setErro] = useState('');
  const v = atual ?? condicoesVazias;
  const preenchido = Boolean(v.clima_manha || v.clima_tarde || v.condicao || v.efetivo !== null || (v.pluviometria_mm ?? null) !== null || v.observacao);

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (!ed) return;
    setErro('');
    if (ed.efetivo !== null && (!Number.isInteger(ed.efetivo) || ed.efetivo < 0 || ed.efetivo > 5000)) return setErro(t('cond.erroEfetivo'));
    const pl = ed.pluviometria_mm ?? null;
    if (pl !== null && (!(pl >= 0) || pl > 1000)) return setErro(t('cond.erroPluviometria'));
    const registro: CondicoesLocal = {
      id: local?.id ?? crypto.randomUUID(), org, obra_id: obra, data, area_id: area,
      dados: { ...ed, observacao: ed.observacao.trim().slice(0, 500) }, status: 'pendente', atualizado_em: agoraMs(),
    };
    await bancoLocal.condicoes.put(registro);
    setEd(null);
    if (navigator.onLine) void sincronizarAgora(qc);
  }

  return (
    <Cartao titulo={t('cond.titulo')} acao={editavel && !ed && (
      <Botao variante="secundario" icone={<CloudSun className="h-4 w-4" />} onClick={() => setEd({ ...v })} data-testid="editar-condicoes">
        {preenchido ? t('app.editar') : t('cond.informar')}</Botao>)}>
      {!ed && (preenchido ? (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4" data-testid="condicoes-resumo">
          <div><dt className="text-xs text-slate-500">{t('cond.manha')}</dt><dd className="font-medium">{v.clima_manha ? t(`cond.clima.${v.clima_manha}`) : '-'}</dd></div>
          <div><dt className="text-xs text-slate-500">{t('cond.tarde')}</dt><dd className="font-medium">{v.clima_tarde ? t(`cond.clima.${v.clima_tarde}`) : '-'}</dd></div>
          <div><dt className="text-xs text-slate-500">{t('cond.condicao')}</dt><dd className="font-medium">{v.condicao ? t(`cond.condicaoOp.${v.condicao}`) : '-'}</dd></div>
          <div><dt className="text-xs text-slate-500">{t('cond.efetivo')}</dt><dd className="font-medium">{v.efetivo ?? '-'}</dd></div>
          {(v.pluviometria_mm ?? null) !== null && <div><dt className="text-xs text-slate-500">{t('cond.pluviometria')}</dt><dd className="font-medium">{v.pluviometria_mm} mm</dd></div>}
          {v.observacao && <div className="col-span-full text-slate-600">{v.observacao}</div>}
          {local && local.status !== 'sincronizado' && (
            <div className="col-span-full">
              {local.status === 'erro' ? <Selo cor="vermelho">{t('sync.erro')}: {local.erro}</Selo>
                : <Selo cor="amarelo"><CloudUpload className="mr-1 h-3 w-3" />{t('sync.naFila')}</Selo>}
            </div>
          )}
        </dl>
      ) : <p className="text-sm text-slate-500">{editavel ? t('cond.vazio') : '-'}</p>)}
      {ed && (
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => void salvar(e)}>
          <Selecao rotulo={t('cond.manha')} value={ed.clima_manha} onChange={(e) => setEd({ ...ed, clima_manha: e.target.value as CondicoesDados['clima_manha'] })}>
            <option value="">-</option>{CLIMAS.map((c) => <option key={c} value={c}>{t(`cond.clima.${c}`)}</option>)}
          </Selecao>
          <Selecao rotulo={t('cond.tarde')} value={ed.clima_tarde} onChange={(e) => setEd({ ...ed, clima_tarde: e.target.value as CondicoesDados['clima_tarde'] })}>
            <option value="">-</option>{CLIMAS.map((c) => <option key={c} value={c}>{t(`cond.clima.${c}`)}</option>)}
          </Selecao>
          <Selecao rotulo={t('cond.condicao')} value={ed.condicao} onChange={(e) => setEd({ ...ed, condicao: e.target.value as CondicoesDados['condicao'] })}>
            <option value="">-</option>{CONDICOES.map((c) => <option key={c} value={c}>{t(`cond.condicaoOp.${c}`)}</option>)}
          </Selecao>
          <Campo rotulo={t('cond.efetivoFrente')} type="number" inputMode="numeric" min={0} max={5000} step={1}
            value={ed.efetivo ?? ''} onChange={(e) => setEd({ ...ed, efetivo: e.target.value === '' ? null : Number(e.target.value) })} />
          <Campo rotulo={t('cond.pluviometriaMm')} type="number" inputMode="decimal" min={0} max={1000} step={0.1}
            value={ed.pluviometria_mm ?? ''} onChange={(e) => setEd({ ...ed, pluviometria_mm: e.target.value === '' ? null : Number(e.target.value) })} />
          <div className="sm:col-span-2">
            <AreaTexto rotulo={t('area.observacao')} maxLength={500} value={ed.observacao} onChange={(e) => setEd({ ...ed, observacao: e.target.value })} />
          </div>
          {erro && <div className="sm:col-span-2"><Aviso tipo="erro">{erro}</Aviso></div>}
          <div className="flex gap-2 sm:col-span-2">
            <Botao type="submit">{t('app.salvar')}</Botao>
            <Botao type="button" variante="secundario" onClick={() => setEd(null)}>{t('app.cancelar')}</Botao>
          </div>
        </form>
      )}
    </Cartao>
  );
}
