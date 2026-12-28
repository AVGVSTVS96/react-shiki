import type { Language, PreloadLanguage } from './types';
import { guessEmbeddedLanguages, isSpecialLang } from 'shiki/core';
import type {
  DynamicImportLanguageRegistration,
  Highlighter,
  HighlighterCore,
  LanguageInput,
  LanguageRegistration,
} from 'shiki';

export const FALLBACK_LANGUAGE = 'plaintext';

const toArray = <T>(value?: T | T[]): T[] => {
  if (value == null) {
    return [];
  }

  return Array.isArray(value) ? value : [value];
};

/** Deferred `LanguageInput` forms (getter, promise, module, array) that shiki resolves itself */
type DynamicLanguage = Exclude<LanguageInput, LanguageRegistration>;

export const isDynamicLanguage = (
  lang: PreloadLanguage
): lang is DynamicLanguage =>
  typeof lang === 'function' ||
  lang instanceof Promise ||
  Array.isArray(lang) ||
  (typeof lang === 'object' && lang != null && 'default' in lang);

const isRegistration = (
  lang: PreloadLanguage
): lang is LanguageRegistration =>
  typeof lang === 'object' && lang != null && !isDynamicLanguage(lang);

/** Dedupe identity: strings and registrations by value, dynamic inputs by reference */
const languageKey = (lang: PreloadLanguage): string | object | null => {
  if (lang == null) {
    return null;
  }

  if (typeof lang === 'string') {
    return `s:${lang}`;
  }

  if (isDynamicLanguage(lang)) {
    return lang;
  }

  return `o:${lang.name}::${lang.scopeName}`;
};

const dedupeLanguages = (langs: PreloadLanguage[]): PreloadLanguage[] => {
  const seen = new Set<string | object>();

  return langs.filter((lang) => {
    const key = languageKey(lang);

    if (key == null || seen.has(key)) {
      return false;
    }

    seen.add(key);

    return true;
  });
};

/**
 * A registration matches a query by name, scopeName (full or its last
 * segment, e.g. "source.tsx" -> "tsx"), aliases, or fileTypes.
 */
const registrationMatches = (
  candidate: LanguageRegistration,
  matches: (str: string | undefined) => boolean
): boolean =>
  matches(candidate.name) ||
  matches(candidate.scopeName) ||
  matches(candidate.scopeName?.split('.').pop()) ||
  !!candidate.aliases?.some(matches) ||
  !!candidate.fileTypes?.some(matches);

interface LanguageResult {
  languageId: string;
  langsToLoad: PreloadLanguage[];
}

/**
 * Resolves the language prop to a shiki language id plus everything the
 * factory should load (primary, preloaded, and custom grammars, deduped).
 */
export const resolveLanguage = (
  lang: Language,
  customLanguages?: LanguageRegistration | LanguageRegistration[],
  langAliases?: Record<string, string>,
  preloadLanguages?: PreloadLanguage | PreloadLanguage[]
): LanguageResult => {
  const customLangs = toArray(customLanguages);
  const preloadLangs = toArray(preloadLanguages);

  const result = (
    languageId: string,
    primary?: Language
  ): LanguageResult => ({
    languageId,
    langsToLoad: dedupeLanguages([
      primary,
      ...preloadLangs,
      ...customLangs,
    ]),
  });

  if (lang == null || (typeof lang === 'string' && !lang.trim())) {
    return result(FALLBACK_LANGUAGE);
  }

  if (typeof lang === 'object') {
    return result(lang.name, lang);
  }

  const normalized = lang.trim();
  const query = normalized.toLowerCase();

  const matches = (str: string | undefined): boolean =>
    str?.toLowerCase() === query;

  // Custom registrations (from both customLanguages and preloadLanguages)
  const customMatch = [...customLangs, ...preloadLangs]
    .filter(isRegistration)
    .find((candidate) => registrationMatches(candidate, matches));

  if (customMatch) {
    return result(customMatch.name || normalized, customMatch);
  }

  const alias = Object.entries(langAliases ?? {}).find(([name]) =>
    matches(name)
  )?.[1];

  if (alias) {
    return result(alias, alias);
  }

  // Any other string passes through to the factory
  return result(normalized, normalized);
};

/**
 * Used in factories to check if language is supported.
 * Objects are validated as grammar registrations (name + scopeName);
 * dynamic imports pass through for shiki to resolve.
 */
export const isLoadableLanguage = <T extends string>(
  lang: PreloadLanguage,
  bundledLanguages: Record<T, DynamicImportLanguageRegistration>
): lang is NonNullable<PreloadLanguage> => {
  if (lang == null) {
    return false;
  }

  if (typeof lang === 'string') {
    return Object.hasOwn(bundledLanguages, lang);
  }

  if (isDynamicLanguage(lang)) {
    return true;
  }

  return (
    typeof lang.name === 'string' && typeof lang.scopeName === 'string'
  );
};

/**
 * Used in hook to resolve loaded language for highlighting.
 * Falls back to "plaintext" if not supported.
 */
export const resolveLoadedLanguage = (
  languageId: string,
  loadedLanguages: string[]
): string =>
  isSpecialLang(languageId) || loadedLanguages.includes(languageId)
    ? languageId
    : FALLBACK_LANGUAGE;

export const getEmbeddedLanguages = (
  code: string,
  languageId: string,
  highlighter: Highlighter | HighlighterCore
): LanguageInput[] => {
  const bundled: Record<string, LanguageInput> =
    highlighter.getBundledLanguages();

  return guessEmbeddedLanguages(code, languageId).flatMap(
    // oxlint-disable-next-line typescript/promise-function-async -- returns shiki's LanguageInput, which can itself be a promise
    (language) =>
      Object.hasOwn(bundled, language) ? (bundled[language] ?? []) : []
  );
};
