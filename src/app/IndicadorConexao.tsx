import { Wifi, WifiOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useOnline } from '@/hooks/useOnline';

export function IndicadorConexao() {
  const { t } = useTranslation();
  const online = useOnline();
  return (
    <span
      role="status"
      data-testid="indicador-conexao"
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide ${online ? 'bg-verde text-white' : 'bg-amber-400 text-marinho'}`}
    >
      {online ? <Wifi className="h-3 w-3" aria-hidden /> : <WifiOff className="h-3 w-3" aria-hidden />}
      {online ? t('conexao.online') : t('conexao.offline')}
    </span>
  );
}
