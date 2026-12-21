import i18n from 'i18next';
import LanguageDetector from 'i18next-browser-languagedetector';
import { initReactI18next } from 'react-i18next';
import en from './locales/en.json';
import es from './locales/es.json';
import ptBR from './locales/pt-BR.json';

export const IDIOMAS = ['pt-BR', 'es', 'en'] as const;
export type Idioma = (typeof IDIOMAS)[number];

void i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources: { 'pt-BR': { translation: ptBR }, es: { translation: es }, en: { translation: en } },
    fallbackLng: 'pt-BR',
    supportedLngs: [...IDIOMAS],
    nonExplicitSupportedLngs: false,
    load: 'currentOnly',
    interpolation: { escapeValue: false },
    detection: { order: ['localStorage', 'navigator'], lookupLocalStorage: 'rdo-idioma', caches: ['localStorage'] },
  });

/** Texto configurável vindo do banco ({"pt-BR": "...", "es": "...", "en": "..."}). */
export function textoI18n(valor: Record<string, string> | null | undefined, idioma = i18n.language): string {
  if (!valor) return '';
  return valor[idioma] ?? valor['pt-BR'] ?? Object.values(valor)[0] ?? '';
}

export default i18n;
