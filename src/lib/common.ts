import { useContext, useEffect, useState } from 'react';
import { Dimensions, Platform, useColorScheme } from 'react-native';
import { ReactReduxContext } from 'react-redux';
import { getLocales } from 'expo-localization';
import moment from 'moment/moment';
import colors, { ACCENT_PALETTES } from '../constants/colors';
import translate from '../i18n/locale';
import { TCredential } from '../types/credential';

export const { height: D_HEIGHT, width: D_WIDTH } = (() => {
  const { width, height } = Dimensions.get('window');
  if (width === 0 && height === 0) {
    return Dimensions.get('screen');
  }
  return { width, height };
})();

const LG_HEIGHT = 900;
const MD_HEIGHT = 800;
const XS_HEIGHT = 690;

export const isSmallScreen = () => {
  if (Platform.OS === 'web') {
    return false;
  }

  return (Platform.OS === 'ios' && D_HEIGHT < XS_HEIGHT && D_WIDTH);
};

export const isMediumScreen = () => {
  if (Platform.OS === 'web') {
    return false;
  }

  return (Platform.OS === 'ios' && D_HEIGHT > MD_HEIGHT && D_HEIGHT < LG_HEIGHT);
};

export const isLargeScreen = () => {
  if (Platform.OS === 'web') {
    return false;
  }

  return (Platform.OS === 'ios' && D_HEIGHT > LG_HEIGHT);
};

export const isValidHttpUrl = (string) => {
  const pattern = new RegExp('^(https?:\\/\\/)' // protocol
    + '((([a-z\\d]([a-z\\d-]*[a-z\\d])*)\\.)+[a-z]{2,}|' // domain name
    + '((\\d{1,3}\\.){3}\\d{1,3})|' // OR ip (v4) address
    + '([a-z\\d]([a-z\\d-]*[a-z\\d])*))' // OR just domain name without .tld
    + '(\\:\\d+)?(\\/[-a-z\\d%_.~+]*)*' // port and path
    + '(\\?[;&a-z\\d%_.~+=-]*)?' // query string
    + '(\\#[-a-z\\d_]*)?$', 'i'); // fragment locator
  return !!pattern.test(string);
};

export const isValidCredential = (credential: TCredential) => isValidHttpUrl(credential.backendURL) && credential.accessToken;

const numberFormatCache = new Map<string, Intl.NumberFormat>();

function getCachedFormatter(localeTag: string, currency: string): Intl.NumberFormat {
  const key = `${localeTag}|${currency}`;
  let formatter = numberFormatCache.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat(localeTag, {
      style: 'currency',
      currency,
    });
    if (numberFormatCache.size > 40) {
      numberFormatCache.clear();
    }
    numberFormatCache.set(key, formatter);
  }
  return formatter;
}

export const localNumberFormat = (currencyCode: string, num: number | bigint) => {
  const [locale] = getLocales() || [];
  const subLocales = ['CA', 'IN'];
  const localeTag = locale?.languageTag && subLocales.some((substring) => locale.languageTag.includes(substring))
    ? locale.languageTag
    : (locale?.languageCode || 'en');

  const cleanCode = typeof currencyCode === 'string' ? currencyCode.trim().toUpperCase() : '';
  const sanitizedCurrency = /^[A-Z]{3}$/.test(cleanCode) ? cleanCode : 'USD';

  try {
    return getCachedFormatter(localeTag, sanitizedCurrency).format(num);
  } catch {
    try {
      return getCachedFormatter(localeTag, 'USD').format(num);
    } catch {
      return `$${num}`;
    }
  }
};

export const useThemeColors = () => {
  const systemScheme = useColorScheme();
  const reduxCtx = useContext(ReactReduxContext);
  const store = reduxCtx?.store;

  const readPrefs = (): {
    scheme: 'system' | 'dark' | 'light';
    accent: 'emerald' | 'blue' | 'indigo' | 'charcoal';
  } => {
    const state = store?.getState?.() as {
      configuration?: {
        colorSchemePreference?: 'system' | 'dark' | 'light';
        accentColorPreference?: 'emerald' | 'blue' | 'indigo' | 'charcoal';
      };
    } | undefined;
    return {
      scheme: state?.configuration?.colorSchemePreference || 'system',
      accent: state?.configuration?.accentColorPreference || 'emerald',
    };
  };

  const [prefs, setPrefs] = useState(readPrefs);

  useEffect(() => {
    if (!store?.subscribe) return undefined;
    setPrefs(readPrefs());
    const unsubscribe = store.subscribe(() => {
      const next = readPrefs();
      setPrefs((prev) => (
        prev.scheme === next.scheme && prev.accent === next.accent ? prev : next
      ));
    });
    return unsubscribe;
  }, [store]);

  const resolvedScheme: 'dark' | 'light' = prefs.scheme === 'dark' || prefs.scheme === 'light'
    ? prefs.scheme
    : (systemScheme === 'dark' ? 'dark' : 'light');

  const accentPalette = ACCENT_PALETTES[prefs.accent] || ACCENT_PALETTES.emerald;
  const accentTokens = accentPalette[resolvedScheme];

  return {
    colors: {
      ...colors,
      ...colors[resolvedScheme],
      primary: accentTokens.primary,
      primaryContrast: accentTokens.primaryContrast,
    },
    colorScheme: resolvedScheme,
    colorSchemePreference: prefs.scheme,
    accentColorPreference: prefs.accent,
  };
};

export const generateRangeTitle = (range: number, start: string, end: string): string => {
  let title = '';

  switch (range) {
    case 1:
      title = `${moment(end).format('MMM')} ${moment(end).year()}`;
      break;
    case 3:
      title = `${translate('home_header_time_range_q')}${moment(start).quarter()} ${moment(start).year()}`;
      break;
    case 6:
      title = `${translate('home_header_time_range_s')}${moment(start).quarter() < 3 ? 1 : 2} ${moment(start).year()}`;
      break;
    case 12:
      title = `${moment(start).year()}`;
      break;
    default:
      title = `${moment(start).year()}`;
      break;
  }

  return title;
};

const snakeToCamel = (str) => str.replace(/(_\w)/g, (match) => match[1].toUpperCase());

export const convertKeysToCamelCase = (data) => {
  if (Array.isArray(data)) {
    return data.map((item) => convertKeysToCamelCase(item));
  }
  if (typeof data === 'object' && data !== null) {
    const camelCaseData = {};
    Object.keys(data).forEach((key) => {
      if (Object.prototype.hasOwnProperty.call(data, key)) {
        const camelKey = snakeToCamel(key);
        if (typeof data[key] === 'object' && data[key] !== null) {
          camelCaseData[camelKey] = convertKeysToCamelCase(data[key]);
        } else {
          camelCaseData[camelKey] = data[key];
        }
      }
    });

    return camelCaseData;
  }

  return data;
};
