import { guessEmbeddedLanguages, isSpecialTheme } from 'shiki/core';
import type { HighlighterCore } from 'shiki';

import type {
  HighlighterFactory,
  HighlighterOptions,
  PreloadLanguage,
  Theme,
} from './types';
import { resolveEngine } from './engine';
import {
  getEmbeddedLanguages,
  isDynamicLanguage,
  isLoadableLanguage,
} from './language';

interface Requirements {
  languageId: string;
  langsToLoad: PreloadLanguage[];
  themesToLoad: Theme[];
}

type HighlighterSource = Pick<
  HighlighterOptions,
  'highlighter' | 'engine'
>;

/**
 * Bundled factories expose their singleton highlighter asynchronously, so we
 * record the last resolved instance here for synchronous lookup. Dynamic
 * grammars and custom themes that shadow a bundled theme name are tracked
 * alongside it so synchronous rendering stays pure and accurate.
 */
const loaded = new WeakMap<
  HighlighterFactory,
  {
    highlighter: HighlighterCore;
    dynamicLanguages: WeakSet<object>;
    overriddenThemes: Set<string>;
  }
>();

const areThemesReady = (
  themesToLoad: Theme[],
  loadedThemes: string[],
  overriddenThemes?: Set<string>
): boolean =>
  themesToLoad.every(
    (theme) =>
      typeof theme === 'string' &&
      !overriddenThemes?.has(theme) &&
      (isSpecialTheme(theme) || loadedThemes.includes(theme))
  );

export const loadHighlighter = async (
  code: string,
  { languageId, langsToLoad, themesToLoad }: Requirements,
  { highlighter: provided, engine }: HighlighterSource,
  factory: HighlighterFactory
): Promise<HighlighterCore> => {
  if (provided) {
    return provided;
  }

  const highlighter = await factory(
    langsToLoad,
    themesToLoad,
    resolveEngine(engine)
  );

  await highlighter.loadLanguage(
    ...getEmbeddedLanguages(code, languageId, highlighter)
  );

  const previous = loaded.get(factory);
  const isSameHighlighter = previous?.highlighter === highlighter;

  const dynamicLanguages = isSameHighlighter
    ? previous.dynamicLanguages
    : new WeakSet();

  const overriddenThemes = isSameHighlighter
    ? previous.overriddenThemes
    : new Set<string>();

  for (const lang of langsToLoad) {
    if (isDynamicLanguage(lang)) {
      dynamicLanguages.add(lang);
    }
  }

  for (const theme of themesToLoad) {
    if (typeof theme === 'string') {
      overriddenThemes.delete(theme);
    } else if (theme.name) {
      overriddenThemes.add(theme.name);
    }
  }

  loaded.set(factory, {
    highlighter,
    dynamicLanguages,
    overriddenThemes,
  });

  return highlighter;
};

/**
 * Returns the resolved highlighter synchronously if every required language
 * and string theme is already loaded. Custom theme objects stay on the effect
 * path so speculative renders never mutate a shared highlighter.
 */
export const findLoadedHighlighter = (
  code: string,
  { languageId, langsToLoad, themesToLoad }: Requirements,
  { highlighter: provided }: HighlighterSource,
  factory: HighlighterFactory
): HighlighterCore | undefined => {
  if (provided) {
    return areThemesReady(themesToLoad, provided.getLoadedThemes())
      ? provided
      : undefined;
  }

  const known = loaded.get(factory);

  if (!known) {
    return undefined;
  }

  const { highlighter, dynamicLanguages, overriddenThemes } = known;

  if (
    !areThemesReady(
      themesToLoad,
      highlighter.getLoadedThemes(),
      overriddenThemes
    )
  ) {
    return undefined;
  }

  const loadedLanguages = highlighter.getLoadedLanguages();
  const bundledLanguages = highlighter.getBundledLanguages();

  const isReady = (lang: PreloadLanguage) => {
    if (!isLoadableLanguage(lang, bundledLanguages)) {
      return true;
    }

    if (isDynamicLanguage(lang)) {
      return dynamicLanguages.has(lang);
    }

    return loadedLanguages.includes(
      typeof lang === 'string' ? lang : lang.name
    );
  };

  return [
    ...langsToLoad,
    ...guessEmbeddedLanguages(code, languageId),
  ].every(isReady)
    ? highlighter
    : undefined;
};
