import * as Localization from 'expo-localization';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

import de from './locales/de.json';
import en from './locales/en.json';

const supported = new Set(['en', 'de']);
const device = Localization.getLocales()?.[0]?.languageCode?.toLowerCase().split('-')[0] ?? 'en';

void i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, de: { translation: de } },
  lng: supported.has(device) ? device : 'en',
  fallbackLng: 'en',
  supportedLngs: ['en', 'de'],
  nonExplicitSupportedLngs: true,
  load: 'languageOnly',
  interpolation: { escapeValue: false },
  compatibilityJSON: 'v4',
});

/** BCP 47 tag for `Intl`, following the UI language. */
export const locale = (): string => (i18n.language === 'de' ? 'de-DE' : 'en-US');

export default i18n;
