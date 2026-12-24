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
 * The bundles only hand out their shared highlighter through a promise, so
 * what a factory last resolved to is kept here for `findLoadedHighlighter`.
 * Dynamic grammars have no name to look up, so the loaded ones are remembered.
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
 * The highlighter `loadHighlighter` would resolve to, if every language the
 * code needs is already in it. Themes need no check: Shiki throws on one that
 * isn't loaded.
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
