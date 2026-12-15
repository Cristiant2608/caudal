import { getLocales } from 'expo-localization';
import { I18n, TranslateOptions } from 'i18n-js';
import moment from 'moment/moment';
import languages from './translations';

const i18n = new I18n();

i18n.translations = {
  ...languages,
};

i18n.enableFallback = true;
i18n.defaultLocale = 'en';

function getSystemLanguageCode(): string {
  const locales = getLocales() || [];
  return locales[0]?.languageCode || 'en';
}

export function applyLocalePreference(preference: 'system' | 'es' | 'en' = 'system'): string {
  const target = preference === 'system' ? getSystemLanguageCode() : preference;
  const supported = Object.keys(languages).includes(target) ? target : 'en';
  i18n.locale = supported;
  moment.locale(supported === 'zh' ? 'zh-cn' : supported);
  return supported;
}

export function getActiveLocale(): string {
  return i18n.locale || 'en';
}

applyLocalePreference('system');

export default function translate(value: string, option: TranslateOptions = null) {
  return i18n.t(value, option);
}
