import { useQueryClient } from '@tanstack/react-query';
import { useLiveQuery } from 'dexie-react-hooks';
import { RefreshCw, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Aviso, Botao, Cartao, Modal, Selo } from '@/components/ui';
import { useOnline } from '@/hooks/useOnline';
import { dataBr } from '@/lib/dados';
import { bancoLocal } from '@/offline/db';
import { useSync } from '@/offline/sync';
import { sincronizarAgora } from './sincronizarAgora';

/** Pendências de sincronização: o que está só neste aparelho. */
export default function Sincronizacao() {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const online = useOnline();
  const sync = useSync();
  const regs = useLiveQuery(() => bancoLocal.registros.where('status').anyOf('pendente', 'erro', 'conflito').toArray(), [], []);
  const fotos = useLiveQuery(() => bancoLocal.fotos.toArray(), [], []);
  const [descartar, setDescartar] = useState<string | null>(null);

  async function tentarDeNovo() {
    await bancoLocal.registros.where('status').equals('erro').modify({ status: 'pendente', erro: undefined });
    await bancoLocal.fotos.where('status').equals('erro').modify({ status: 'pendente', erro: undefined });
    await sincronizarAgora(qc);
  }

  async function confirmarDescarte() {
    if (!descartar) return;
    await bancoLocal.fotos.where('registro_id').equals(descartar).delete();
    await bancoLocal.registros.delete(descartar);
    setDescartar(null);
    await qc.invalidateQueries({ queryKey: ['registros'] });
  }

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-marinho">{t('sync.titulo')}</h1>
      <Aviso tipo={sync.estado === 'erro' ? 'erro' : 'info'}>{t(`sync.estado.${sync.estado}`)} · {t('sync.pendentesAviso', { count: sync.pendentes })}</Aviso>
      <Botao icone={<RefreshCw className="h-4 w-4" />} disabled={!online} onClick={() => void tentarDeNovo()}>{t('sync.sincronizarAgora')}</Botao>
      <Cartao titulo={t('sync.registros', { count: regs.length })}>
        {regs.length === 0 ? <p className="text-sm text-slate-500">{t('sync.nadaPendente')}</p> : (
          <ul className="divide-y divide-slate-100">
            {regs.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <Link to={`/rdo/${r.obra_id}/${r.data}/area/${r.area_id}/registro/${r.id}`} className="min-w-0">
                  <div className="font-medium text-marinho">{dataBr(r.data, i18n.language)}{r.excluir ? ` · ${t('sync.exclusao')}` : ''}</div>
                  {r.erro && <div className="text-xs text-red-700">{r.erro}</div>}
                </Link>
                <div className="flex items-center gap-1">
                  <Selo cor={r.status === 'pendente' ? 'amarelo' : 'vermelho'}>{t(`sync.statusRegistro.${r.status}`)}</Selo>
                  {r.status !== 'pendente' && <Botao variante="fantasma" aria-label={t('sync.descartar')} icone={<Trash2 className="h-4 w-4" />} onClick={() => setDescartar(r.id)} />}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Cartao>
      <Cartao titulo={t('sync.fotos', { count: fotos.length })}>
        <p className="text-sm text-slate-600">{t('sync.fotosExplica', { mb: (fotos.reduce((s, f) => s + f.tamanho, 0) / 1048576).toFixed(1) })}</p>
        {fotos.some((f) => f.status === 'erro') && <Aviso tipo="erro">{fotos.filter((f) => f.erro).map((f) => f.erro).join(' · ')}</Aviso>}
      </Cartao>
      <Modal aberto={Boolean(descartar)} titulo={t('sync.descartar')} aoFechar={() => setDescartar(null)}
        rodape={<><Botao variante="secundario" onClick={() => setDescartar(null)}>{t('app.cancelar')}</Botao><Botao variante="perigo" onClick={() => void confirmarDescarte()}>{t('sync.descartar')}</Botao></>}>
        <p className="text-sm">{t('sync.descartarAviso')}</p>
      </Modal>
    </div>
  );
}
