import { useTranslation } from 'react-i18next';
import { IDIOMAS } from '@/i18n';

const ROTULOS: Record<string, string> = { 'pt-BR': 'PT', es: 'ES', en: 'EN' };

export function SeletorIdioma({ escuro, aoMudar }: { escuro?: boolean; aoMudar?: (idioma: string) => void }) {
  const { i18n } = useTranslation();
  return (
    <div className="flex gap-1" role="group" aria-label="Idioma / Language">
      {IDIOMAS.map((l) => {
        const ativo = i18n.language === l;
        return (
          <button
            key={l}
            type="button"
            aria-pressed={ativo}
            onClick={() => { void i18n.changeLanguage(l); aoMudar?.(l); }}
            className={`rounded px-2 py-1 text-xs font-semibold ${ativo ? (escuro ? 'bg-white text-marinho' : 'bg-marinho text-white') : escuro ? 'text-white/80 hover:bg-white/10' : 'text-marinho hover:bg-marinho-50'}`}
          >
            {ROTULOS[l]}
          </button>
        );
      })}
    </div>
  );
}
