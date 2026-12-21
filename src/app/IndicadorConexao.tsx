import { AlertTriangle, CheckCircle2, Loader2, Wifi, WifiOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useOnline } from '@/hooks/useOnline';
import { useSync, type EstadoSync } from '@/offline/sync';

const ESTILO: Record<EstadoSync, string> = {
  online: 'bg-verde text-white',
  offline: 'bg-amber-400 text-marinho',
  sincronizando: 'bg-marinho-600 text-white',
  sincronizado: 'bg-verde text-white',
  erro: 'bg-red-600 text-white',
};
const ICONE = { online: Wifi, offline: WifiOff, sincronizando: Loader2, sincronizado: CheckCircle2, erro: AlertTriangle };

/** ONLINE · OFFLINE · SINCRONIZANDO · SINCRONIZADO · ERRO DE SINCRONIZAÇÃO */
export function IndicadorConexao() {
  const { t } = useTranslation();
  const online = useOnline();
  const { estado: e, pendentes } = useSync();
  const estado: EstadoSync = !online ? 'offline' : e === 'offline' ? 'online' : e;
  const I = ICONE[estado];
  return (
    <Link to="/sincronizacao" role="status" data-testid="indicador-conexao" data-estado={estado}
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide ${ESTILO[estado]}`}>
      <I className={`h-3 w-3 ${estado === 'sincronizando' ? 'animate-spin' : ''}`} aria-hidden />
      {t(`conexao.${estado}`)}{pendentes > 0 ? ` · ${pendentes}` : ''}
    </Link>
  );
}
