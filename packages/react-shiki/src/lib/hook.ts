import { useEffect, useMemo, useState, useRef } from 'react';
import type { CodeToHastOptions, HighlighterCore } from 'shiki';

import type {
  HighlightCache,
  HighlighterFactory,
  HighlighterOptionsFor,
  HighlightResult,
  HighlightResultMap,
  Language,
  OutputFormat,
  PreloadLanguage,
  Theme,
  Themes,
  TimeoutState,
} from './types';

import {
  throttleHighlighting,
  useHydrated,
  useStableValue,
} from './utils';
import { useFeatureStyles } from './styles';
import { findLoadedHighlighter, loadHighlighter } from './highlighter';
import { resolveLanguage, resolveLoadedLanguage } from './language';
import { renderReact } from './render';
import type { LineElements } from './render';
import { resolveTheme } from './theme';
import { createTokenizer } from './tokenize';
import type { Tokenizer } from './tokenize';
import { buildShikiOptions } from './options';

interface HighlightRequest<F extends OutputFormat> {
  factory: HighlighterFactory;
  customEngine: boolean;
  code: string;
  cacheKey: string | undefined;
  resolved: {
    languageId: string;
    langsToLoad: PreloadLanguage[];
    themesToLoad: Theme[];
    shikiOptions: CodeToHastOptions;
    tokenize: Tokenizer;
    lineElements: LineElements;
  };
  options: HighlighterOptionsFor<F>;
}

const highlight = <F extends OutputFormat>(
  highlighter: HighlighterCore,
  { code, resolved, options }: HighlightRequest<F>,
  transformers: CodeToHastOptions['transformers']
): HighlightResultMap[F] => {
  const format: OutputFormat = options.outputFormat ?? 'react';

  const shikiOptions = {
    ...resolved.shikiOptions,
    transformers: [
      ...(transformers ?? []),
      ...(resolved.shikiOptions.transformers ?? []),
    ],
    lang: resolveLoadedLanguage(
      resolved.languageId,
      highlighter.getLoadedLanguages()
    ),
  };

  const outputs = {
    react: () =>
      renderReact(
        highlighter,
        code,
        shikiOptions,
        { ...options, transformers },
        resolved
      ),
    html: () => highlighter.codeToHtml(code, shikiOptions),
    tokens: () => resolved.tokenize(highlighter, code, shikiOptions),
  } satisfies { [K in OutputFormat]: () => HighlightResultMap[K] };

  // Untyped call sites can pass formats outside OutputFormat; degrade to
  // react rendering like the pre-tokens ternary did instead of throwing.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion, anti-slop/require-safety-comment-for-type-assertion -- outputs[format] returns HighlightResultMap[format], and TS can't tie format to the generic F
  return (outputs[format] ?? outputs.react)() as HighlightResultMap[F];
};

const readCache = <F extends OutputFormat>(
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

const sources = new WeakMap<object, number>();
let nextSource = 0;

const sourceId = (source: HighlighterCore | HighlighterFactory) => {
  const id = sources.get(source) ?? ++nextSource;
  sources.set(source, id);

  return id;
};

interface ShownHighlight<F extends OutputFormat> {
  cache?: HighlightCache;
  request: HighlightRequest<F> | undefined;
  result: HighlightResult<F>;
}

// Inline engine constructors create another instance on the render
// triggered by loading. Consume the completed request on that render.
const useEngineFactory = <F extends OutputFormat>(
  factory: HighlighterFactory,
  engine: HighlighterOptionsFor<F>['engine'],
  loaded: HighlightRequest<F> | undefined,
  code: string,
  resolved: HighlightRequest<F>['resolved']
) => {
  const committed = useRef(loaded);

  useEffect(() => {
    committed.current = loaded;
  }, [loaded]);

  return loaded?.customEngine &&
    loaded !== committed.current &&
    typeof engine === 'object' &&
    loaded.code === code &&
    loaded.resolved === resolved
    ? loaded.factory
    : factory;
};

export const useHighlight = <F extends OutputFormat = 'react'>(
  code: string,
  lang: Language,
  themeInput: Theme | Themes,
  optionsInput: HighlighterOptionsFor<F> | undefined,
  suppliedFactory: HighlighterFactory
): HighlightResult<F> => {
  const [loaded, setLoaded] = useState<{
    request: HighlightRequest<F>;
    highlighter: HighlighterCore;
  }>();

  const { cache, transformers, engine, ...rest } = optionsInput ?? {};
  const callbacks = useStableValue(transformers);

  // This hook owns the line-number/highlight output, so it also owns the
  // corresponding styles. The primitive boolean limits effect reruns.
  useFeatureStyles(
    Boolean(rest.showLineNumbers || rest.highlightLineNumbers?.length)
  );

  const stableLang = useStableValue(lang);
  const stableTheme = useStableValue(themeInput);
  const stableOpts = useStableValue(rest);

  const {
    showLineNumbers,
    startingLineNumber,
    highlightLineNumbers,
    delay,
    ...tokenOptions
  } = stableOpts;

  const inputs = useStableValue(tokenOptions);

  const resources = useMemo(
    () => ({
      ...resolveLanguage(
        stableLang,
        // oxlint-disable-next-line typescript/no-deprecated -- the hook still honors its own deprecated prop
        inputs.customLanguages,
        inputs.langAlias,
        inputs.preloadLanguages
      ),
      theme: resolveTheme(stableTheme),
      tokenize: createTokenizer(),
    }),
    [stableLang, stableTheme, inputs]
  );

  const resolved = useMemo(() => {
    const { languageId, langsToLoad, theme, tokenize } = resources;

    return {
      languageId,
      langsToLoad,
      themesToLoad: theme.themesToLoad,
      shikiOptions: buildShikiOptions(languageId, theme, stableOpts),
      tokenize,
      lineElements: new WeakMap(),
    };
  }, [resources, stableOpts]);

  const highlighterFactory = useEngineFactory(
    suppliedFactory,
    engine,
    loaded?.request,
    code,
    resolved
  );

  const hasCache = Boolean(cache) && !callbacks?.length;
  const source = stableOpts.highlighter ?? highlighterFactory;

  const cacheScope = useMemo(
    () =>
      hasCache
        ? JSON.stringify([
            sourceId(source),
            stableOpts.showLineNumbers,
            stableOpts.outputFormat ?? 'react',
            resolved.shikiOptions,
            stableOpts.startingLineNumber,
            stableOpts.highlightLineNumbers,
          ])
        : undefined,
    [hasCache, resolved, stableOpts, source]
  );

  const cacheKey = cacheScope && `${cacheScope}\n${code}`;

  const customEngine = typeof engine === 'object';

  const request = useMemo(
    (): HighlightRequest<F> => ({
      code,
      cacheKey,
      factory: highlighterFactory,
      customEngine,
      resolved,
      options: stableOpts,
    }),
    [
      code,
      cacheKey,
      resolved,
      stableOpts,
      highlighterFactory,
      customEngine,
    ]
  );

  const shown = useRef<ShownHighlight<F>>({
    request: undefined,
    result: null,
  });

  const isHydrated = useHydrated();

  // Loading and throttling only decide when the request is ready. Inline
  // transformers change on every render and must never restart that work.
  const current = useMemo(() => {
    if (!isHydrated || !resolved.languageId) {
      return null;
    }

    const cached = readCache<F>(cache, request.cacheKey);

    if (cached !== null) {
      return { result: cached };
    }

    try {
      if (stableOpts.delay && loaded?.request !== request) {
        return null;
      }

      const highlighter =
        loaded?.request === request
          ? loaded.highlighter
          : findLoadedHighlighter(
              code,
              resolved,
              stableOpts,
              highlighterFactory
            );

      return highlighter
        ? { result: highlight(highlighter, request, callbacks) }
        : null;
    } catch (error) {
      return { result: null, error };
    }
  }, [
    cache,
    callbacks,
    code,
    highlighterFactory,
    isHydrated,
    loaded,
    request,
    resolved,
    stableOpts,
  ]);

  const timeoutControl = useRef<TimeoutState>({
    nextAllowedTime: 0,
    timeoutId: undefined,
  });

  const strictModeCachedKey = useRef<
    { cache: HighlightCache; key: string } | undefined
  >(undefined);

  // StrictMode replays effects without a real unmount, so drop the entry its
  // simulated cleanup just cached; otherwise partial streaming code would be
  // stored. Only a `Map` is known to support deletion; other caches keep it.
  useEffect(() => {
    const replayKey = strictModeCachedKey.current;

    if (replayKey !== undefined) {
      strictModeCachedKey.current = undefined;

      if (replayKey.cache instanceof Map) {
        replayKey.cache.delete(replayKey.key);
      }
    }

    return () => {
      const {
        request: shownRequest,
        result,
        cache: target,
      } = shown.current;

      if (
        shownRequest?.cacheKey &&
        result !== null &&
        result !== '' &&
        target &&
        target.get(shownRequest.cacheKey) === undefined
      ) {
        target.set(shownRequest.cacheKey, result);
        strictModeCachedKey.current = {
          cache: target,
          key: shownRequest.cacheKey,
        };
      }
    };
  }, []);

  useEffect(() => {
    if (current?.result != null) {
      shown.current = { cache, request, result: current.result };
    } else if (current && 'error' in current) {
      console.error('[react-shiki] highlight failed', current.error);
    }
  }, [cache, request, current]);

  const pending =
    isHydrated && Boolean(resolved.languageId) && current === null;

  useEffect(() => {
    const timeouts = timeoutControl.current;
    let isCurrent = true;

    const run = async () => {
      try {
        const highlighter = await loadHighlighter(
          request.code,
          request.resolved,
          request.options,
          request.factory
        );

        if (isCurrent) {
          setLoaded({ request, highlighter });
        }
      } catch (error) {
        console.error('[react-shiki] highlight failed', error);
      }
    };

    if (pending && request.options.delay) {
      throttleHighlighting(run, timeoutControl, request.options.delay);
    } else if (pending) {
      void run();
    }

    return () => {
      isCurrent = false;
      clearTimeout(timeouts.timeoutId);
    };
  }, [request, pending]);

  const fallback =
    (shown.current.request?.options.outputFormat ?? 'react') ===
    (request.options.outputFormat ?? 'react')
      ? shown.current.result
      : null;

  return current?.result ?? fallback;
};
