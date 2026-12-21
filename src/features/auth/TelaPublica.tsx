import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { SeletorIdioma } from '@/app/SeletorIdioma';

export function TelaPublica({ titulo, children }: { titulo: string; children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-dvh flex-col bg-fundo">
      <header className="bg-marinho px-4 py-4 text-white">
        <div className="mx-auto flex max-w-md items-center justify-between">
          <span className="text-lg font-bold tracking-tight">{t('app.nome')}</span>
          <SeletorIdioma escuro />
        </div>
      </header>
      <main className="mx-auto w-full max-w-md flex-1 p-4 pt-8">
        <h1 className="mb-5 text-2xl font-bold text-marinho">{titulo}</h1>
        {children}
      </main>
    </div>
  );
}
