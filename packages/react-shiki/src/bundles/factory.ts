import { resolveEngine } from '../lib/engine';
import type {
  Awaitable,
  DynamicImportLanguageRegistration,
  HighlighterCore,
  RegexEngine,
} from 'shiki/core';
import type {
  HighlighterFactory,
  HighlighterOptions,
  PreloadLanguage,
  Theme,
} from '../lib/types';
import { isLoadableLanguage } from '../lib/language';

type GetSingletonHighlighter = (options: {
  langs: NonNullable<PreloadLanguage>[];
  themes: Theme[];
  engine: Awaitable<RegexEngine>;
}) => Promise<HighlighterCore>;

/** Each bundle shares one highlighter per engine. Creating a factory
 * does not start any imports, so a render can safely look it up. */
export const bundledHighlighterFactory = (
  createSingleton: () => GetSingletonHighlighter,
  bundledLanguages: Record<string, DynamicImportLanguageRegistration>
) => {
  const create = (
    engine: HighlighterOptions['engine']
  ): HighlighterFactory => {
    const getHighlighter = createSingleton();

    return async (langsToLoad, themesToLoad) => {
      const resolved = await resolveEngine(engine);

      return await getHighlighter({
        langs: langsToLoad.filter((lang) =>
          isLoadableLanguage(lang, bundledLanguages)
        ),
        themes: themesToLoad,
        engine: resolved,
      });
    };
  };

  const javascript = create('javascript');
  const oniguruma = create('oniguruma');

  const custom = new WeakMap<
    Awaitable<RegexEngine>,
    HighlighterFactory
  >();

  return (engine: HighlighterOptions['engine'] = 'javascript') => {
    if (engine === 'javascript') {
      return javascript;
    }

    if (engine === 'oniguruma') {
      return oniguruma;
    }

    if (typeof engine !== 'object' || engine === null) {
      return create(engine);
    }

    const existing = custom.get(engine);

    if (existing) {
      return existing;
    }

    const factory = create(engine);
    custom.set(engine, factory);

    return factory;
  };
};
