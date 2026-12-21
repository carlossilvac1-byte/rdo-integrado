import { useTranslation } from 'react-i18next';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { Botao } from '@/components/ui';

/** Nova versão publicada: o usuário decide quando recarregar (não perde o que digitava). */
export function AvisoAtualizacao() {
  const { t } = useTranslation();
  const { needRefresh: [precisa], updateServiceWorker } = useRegisterSW();
  if (!precisa) return null;
  return (
    <div className="fixed inset-x-4 bottom-20 z-50 mx-auto flex max-w-md items-center justify-between gap-3 rounded-xl bg-marinho p-3 text-sm text-white shadow-lg md:bottom-6">
      <span>{t('app.atualizacaoDisponivel')}</span>
      <Botao variante="secundario" onClick={() => void updateServiceWorker(true)}>{t('app.atualizar')}</Botao>
    </div>
  );
}
