import { guessEmbeddedLanguages } from 'shiki/core';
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
 * grammars have no upfront id to check, so loaded references are tracked too.
 */
const loaded = new WeakMap<
  HighlighterFactory,
  { highlighter: HighlighterCore; dynamicLanguages: WeakSet<object> }
>();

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

  const dynamicLanguages =
    previous?.highlighter === highlighter
      ? previous.dynamicLanguages
      : new WeakSet();

  for (const lang of langsToLoad) {
    if (isDynamicLanguage(lang)) {
      dynamicLanguages.add(lang);
    }
  }

  loaded.set(factory, { highlighter, dynamicLanguages });

  return highlighter;
};

/**
 * Returns the resolved highlighter synchronously if every language required
 * for `code` is already loaded. Themes are left to Shiki, which throws if one
 * is missing.
 */
export const findLoadedHighlighter = (
  code: string,
  { languageId, langsToLoad }: Requirements,
  { highlighter: provided }: HighlighterSource,
  factory: HighlighterFactory
): HighlighterCore | undefined => {
  if (provided) {
    return provided;
  }

  const known = loaded.get(factory);

  if (!known) {
    return undefined;
  }

  const { highlighter, dynamicLanguages } = known;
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
