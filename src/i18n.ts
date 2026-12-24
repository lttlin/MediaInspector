import en from './locales/en.json' with { type: 'json' }
import hans from './locales/zh-Hans.json' with { type: 'json' }
import hant from './locales/zh-Hant.json' with { type: 'json' }
import ja from './locales/ja.json' with { type: 'json' }
import ko from './locales/ko.json' with { type: 'json' }
import es from './locales/es.json' with { type: 'json' }

export const locales = { en, 'zh-Hans': hans, 'zh-Hant': hant, ja, ko, es }
export const languageNames = {
  en: 'English',
  'zh-Hans': '简体中文',
  'zh-Hant': '繁體中文',
  ja: '日本語',
  ko: '한국어',
  es: 'Español',
}
export type Lang = keyof typeof locales
export type Key = keyof typeof en
export type Translate = (key: Key) => string
export const preference = 'mediainspector.language'

export function resolveLanguage(
  languages: readonly string[],
  language?: string,
  manual?: string | null,
): Lang {
  if (manual && Object.hasOwn(locales, manual)) return manual as Lang
  for (const raw of [...languages, language]) {
    if (!raw) continue
    try {
      const loc = new Intl.Locale(raw.replaceAll('_', '-'))
      if (loc.language === 'zh') {
        if (loc.script === 'Hans') return 'zh-Hans'
        if (loc.script === 'Hant') return 'zh-Hant'
        return ['TW', 'HK', 'MO'].includes(loc.region ?? '') ? 'zh-Hant' : 'zh-Hans'
      }
      if (Object.hasOwn(locales, loc.language)) return loc.language as Lang
    } catch {
      /* Skip malformed browser preferences. */
    }
  }
  return 'en'
}
export function initialPreference(): Lang | 'auto' {
  try {
    const chosen = localStorage.getItem(preference)
    if (chosen && Object.hasOwn(locales, chosen)) return chosen as Lang
  } catch {
    /* Private contexts may disable storage. */
  }
  return 'auto'
}
export const browserLanguage = () => resolveLanguage(navigator.languages ?? [], navigator.language)
export const translator = (lang: Lang): Translate => {
  const bundle: Partial<Record<Key, string>> = locales[lang]
  return (key) => bundle[key] || en[key]
}
