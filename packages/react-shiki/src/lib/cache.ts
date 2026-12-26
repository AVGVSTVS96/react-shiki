import type {
  CodeToHastOptions,
  GrammarState,
  HighlighterCore,
} from 'shiki';
import type {
  HighlightCache,
  HighlighterFactory,
  HighlighterOptionsFor,
  HighlightResult,
  HighlightResultMap,
  OutputFormat,
  PreloadLanguage,
} from './types';

type Source = HighlighterCore | HighlighterFactory;

const ids = new WeakMap<object, number>();
let nextId = 0;

const identity = (value: Source | GrammarState | PreloadLanguage) => {
  if (value == null || typeof value === 'string') {
    return value;
  }

  const id = ids.get(value) ?? ++nextId;
  ids.set(value, id);

  return id;
};

/** Grammar states can have identical scopes but different closing delimiters.
 * Keep opaque inputs by identity and serialize the rest once per configuration.
 */
export const cacheScope = (
  source: Source,
  options: HighlighterOptionsFor<OutputFormat>,
  {
    langsToLoad,
    shikiOptions,
  }: {
    langsToLoad: PreloadLanguage[];
    shikiOptions: CodeToHastOptions;
  },
  {
    transformers,
    decorations,
  }: Pick<CodeToHastOptions, 'transformers' | 'decorations'>
): string | undefined => {
  if (
    transformers?.length ||
    decorations?.some((item) => item.transform)
  ) {
    return undefined;
  }

  const { grammarState, ...config } = shikiOptions;

  return JSON.stringify([
    identity(source),
    langsToLoad.map(identity),
    grammarState && identity(grammarState),
    options.outputFormat ?? 'react',
    options.showLineNumbers,
    options.startingLineNumber,
    options.highlightLineNumbers,
    config,
    decorations,
  ]);
};

export const readCache = <F extends OutputFormat>(
  cache: HighlightCache | undefined,
  key: string | undefined
): HighlightResult<F> => {
  if (!key) {
    return null;
  }

  // oxlint-disable-next-line typescript/no-unsafe-type-assertion, anti-slop/require-safety-comment-for-type-assertion -- the key includes outputFormat, so an entry under it is HighlightResultMap[F]
  const cached = cache?.get(key) as HighlightResultMap[F] | undefined;

  return cached === undefined || cached === '' ? null : cached;
};

export const writeCache = (shown?: {
  cache?: HighlightCache;
  cacheKey?: string;
  result: HighlightResultMap[OutputFormat];
}): (() => void) | undefined => {
  const { cache, cacheKey, result } = shown ?? {};

  if (
    !cache ||
    !cacheKey ||
    result == null ||
    result === '' ||
    cache.get(cacheKey) !== undefined
  ) {
    return undefined;
  }

  cache.set(cacheKey, result);

  return () => {
    if (cache instanceof Map && cache.get(cacheKey) === result) {
      cache.delete(cacheKey);
    }
  };
};
