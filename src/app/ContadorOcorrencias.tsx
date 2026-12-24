import { useTranslation } from 'react-i18next';
import { useAuth } from '@/features/auth/useAuth';
import { useOcorrencias } from '@/features/ocorrencias/hooks';
import { hojeIso } from '@/lib/dados';
import { emAberto, vencida } from '@/lib/ocorrencias';

/** Contador na aba: vencidas (vermelho) + as minhas em aberto. */
export function ContadorOcorrencias() {
  const { t } = useTranslation();
  const { contexto } = useAuth();
  const { lista } = useOcorrencias();
  const hoje = hojeIso();
  const vencidas = lista.filter((o) => vencida(o, hoje)).length;
  const minhas = lista.filter((o) => emAberto(o) && !vencida(o, hoje) && o.responsavel_id === contexto.usuario?.id).length;
  const n = vencidas + minhas;
  if (!n) return null;
  return (
    <span aria-label={t('oc.contador', { count: n })} data-testid="contador-ocorrencias"
      className={`ml-auto inline-flex min-w-5 items-center justify-center rounded-full px-1.5 text-[10px] font-bold text-white ${vencidas ? 'bg-red-600' : 'bg-amber-500'}`}>
      {n > 99 ? '99+' : n}
    </span>
  );
}
