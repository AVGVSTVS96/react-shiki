import { useEffect, useMemo, useRef, useState } from 'react';
import type { CodeToHastOptions, HighlighterCore } from 'shiki';

import type {
  HighlightCache,
  HighlighterFactory,
  HighlighterOptionsFor,
  HighlightResult,
  HighlightResultMap,
  Language,
  OutputFormat,
  Theme,
  Themes,
} from './types';

import { useHydrated, useStableValue } from './utils';
import { cacheScope, readCache, writeCache } from './cache';
import { useFeatureStyles } from './styles';
import {
  findLoadedHighlighter,
  loadHighlighter,
  warnEngineConflict,
} from './highlighter';
import {
  isLanguageLoaded,
  resolveLanguage,
  resolveLoadedLanguage,
  samePreloads,
} from './language';
import { renderReact } from './render';
import type { LineElements } from './render';
import { resolveTheme } from './theme';
import { createTokenizer } from './tokenize';
import { buildShikiOptions } from './options';

type RenderOptions = Pick<
  CodeToHastOptions,
  'transformers' | 'decorations'
>;

const useHighlightResources = (
  lang: Language,
  themeInput: Theme | Themes,
  options: HighlighterOptionsFor<OutputFormat>,
  preloads: HighlighterOptionsFor<OutputFormat>['preloadLanguages']
) => {
  const {
    showLineNumbers,
    startingLineNumber,
    highlightLineNumbers,
    delay,
    meta,
    rootStyle,
    tabindex,
    ...tokenOptions
  } = options;

  const inputs = useStableValue({
    lang,
    themeInput,
    ...tokenOptions,
  });

  // Presentation changes can reuse tokens. After an interrupted render the
  // tokenizer checks the grammar, themes and source prefix before resuming.
  const resources = useMemo(
    () => ({
      ...resolveLanguage(inputs.lang, preloads, inputs.langAlias),
      theme: resolveTheme(inputs.themeInput),
      tokenize: createTokenizer(),
    }),
    [inputs, preloads]
  );

  return useMemo(() => {
    const { languageId, langsToLoad, theme, tokenize } = resources;
    const lineElements: LineElements = new WeakMap();

    return {
      languageId,
      langsToLoad,
      themesToLoad: theme.themesToLoad,
      shikiOptions: buildShikiOptions(languageId, theme, options),
      tokenize,
      lineElements,
    };
  }, [resources, options]);
};

interface HighlightRequest<F extends OutputFormat> {
  code: string;
  cacheKey: string | undefined;
  resolved: ReturnType<typeof useHighlightResources>;
  options: HighlighterOptionsFor<F>;
}

const highlight = <F extends OutputFormat>(
  highlighter: HighlighterCore,
  { code, resolved, options, cacheKey }: HighlightRequest<F>,
  { transformers, decorations }: RenderOptions
) => {
  const format: OutputFormat = options.outputFormat ?? 'react';

  const shikiOptions = {
    ...resolved.shikiOptions,
    decorations,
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
        { ...options, transformers, decorations },
        resolved
      ),
    html: () => highlighter.codeToHtml(code, shikiOptions),
    tokens: () => resolved.tokenize(highlighter, code, shikiOptions),
  } satisfies { [K in OutputFormat]: () => HighlightResultMap[K] };

  // Untyped callers can supply an unknown format. Fall back to React.
  const render = Object.hasOwn(outputs, format)
    ? outputs[format]
    : outputs.react;

  return {
    // Unknown languages may be registered later. Don't keep their plain text.
    cacheKey:
      shikiOptions.lang === resolved.languageId ? cacheKey : undefined,
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion, anti-slop/require-safety-comment-for-type-assertion -- the mapped type above checks the return type for each format
    result: render() as HighlightResultMap[F],
  };
};

interface LoadedHighlight<F extends OutputFormat> {
  request: HighlightRequest<F>;
  highlighter: HighlighterCore;
}

interface ShownHighlight<F extends OutputFormat> {
  cache?: HighlightCache;
  cacheKey?: string;
  format: OutputFormat;
  result: HighlightResultMap[F];
}

interface HighlightAttempt<F extends OutputFormat> {
  loaded?: LoadedHighlight<F>;
  callbacks: RenderOptions;
}

/** Only missing resources and explicitly delayed requests need an effect. */
const useLoadHighlighter = <F extends OutputFormat>(
  request: HighlightRequest<F> | null,
  highlighterFactory: HighlighterFactory,
  engine: HighlighterOptionsFor<F>['engine'],
  onLoad: (ready: LoadedHighlight<F>) => void
) => {
  const nextAllowed = useRef(0);
  const factory = useRef(highlighterFactory);

  useEffect(() => {
    factory.current = highlighterFactory;
  }, [highlighterFactory]);

  useEffect((): (() => void) | undefined => {
    if (!request) {
      return undefined;
    }

    let active = true;
    const { code, resolved, options } = request;
    const { delay } = options;

    const load = async () => {
      try {
        const highlighter = await loadHighlighter(
          code,
          resolved,
          { highlighter: options.highlighter, engine },
          factory.current
        );

        if (active) {
          onLoad({ request, highlighter });
        }
      } catch (error) {
        console.error('[react-shiki] highlight failed', error);
      }
    };

    let timer: ReturnType<typeof setTimeout> | undefined;

    if (delay) {
      timer = setTimeout(
        () => {
          nextAllowed.current = Date.now() + delay;
          void load();
        },
        Math.max(0, nextAllowed.current - Date.now())
      );
    } else {
      void load();
    }

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [request, engine, onLoad]);
};

export const useHighlight = <F extends OutputFormat = 'react'>(
  code: string,
  lang: Language,
  themeInput: Theme | Themes,
  optionsInput: HighlighterOptionsFor<F> | undefined,
  highlighterFactory: HighlighterFactory
): HighlightResult<F> => {
  const {
    cache,
    transformers,
    decorations,
    engine,
    preloadLanguages,
    ...rest
  } = optionsInput ?? {};

  const callbacks = useStableValue({ transformers, decorations });

  useFeatureStyles(
    Boolean(rest.showLineNumbers || rest.highlightLineNumbers?.length)
  );

  const shown = useRef<ShownHighlight<F> | undefined>(undefined);
  const lastAttempt = useRef<HighlightAttempt<F> | undefined>(undefined);
  const isHydrated = useHydrated();
  const [loaded, setLoaded] = useState<LoadedHighlight<F>>();

  const config = useStableValue({ lang, themeInput, options: rest });
  const { options: stableOpts } = config;

  const preloads = useStableValue(preloadLanguages, (a, b) => {
    const last = lastAttempt.current?.loaded;

    // A replacement loader may arrive with the first import. If the
    // grammar is still missing, give the replacement one chance to load.
    const completing =
      loaded?.request.code === code &&
      loaded.request.options === stableOpts &&
      loaded !== last &&
      (last?.request.options === stableOpts ||
        isLanguageLoaded(
          loaded.request.resolved.languageId,
          loaded.highlighter.getLoadedLanguages()
        ));

    return samePreloads(a, b, completing);
  });

  const resolved = useHighlightResources(
    config.lang,
    config.themeInput,
    stableOpts,
    preloads
  );

  const source = stableOpts.highlighter ?? highlighterFactory;
  const hasCache = Boolean(cache);

  const scope = useMemo(
    () =>
      hasCache
        ? cacheScope(source, stableOpts, resolved, callbacks)
        : undefined,
    [hasCache, source, stableOpts, resolved, callbacks]
  );

  const cacheKey = scope && `${scope}\n${code}`;

  const request = useMemo(
    (): HighlightRequest<F> => ({
      code,
      cacheKey,
      resolved,
      options: stableOpts,
    }),
    [code, cacheKey, resolved, stableOpts]
  );

  const current = useMemo(() => {
    if (!isHydrated || !request.resolved.languageId) {
      return null;
    }

    const cached = readCache<F>(cache, request.cacheKey);

    if (cached !== null) {
      return { result: cached, cacheKey: request.cacheKey };
    }

    // Even a failed attempt consumes its turn. A new callback waits
    // for the next tick while the last successful output stays visible.
    const previous = lastAttempt.current;

    if (
      request.options.delay &&
      (loaded?.request !== request ||
        (previous?.loaded === loaded && previous.callbacks !== callbacks))
    ) {
      return null;
    }

    try {
      const highlighter =
        loaded?.request === request
          ? loaded.highlighter
          : findLoadedHighlighter(
              request.code,
              request.resolved,
              request.options,
              highlighterFactory
            );

      return highlighter
        ? highlight(highlighter, request, callbacks)
        : null;
    } catch (error) {
      return { result: null, error };
    }
  }, [cache, callbacks, highlighterFactory, isHydrated, loaded, request]);

  const pending =
    isHydrated && Boolean(resolved.languageId) && current === null;

  useLoadHighlighter(
    pending ? request : null,
    highlighterFactory,
    engine,
    setLoaded
  );

  const undoWrite = useRef<ReturnType<typeof writeCache>>(undefined);

  useEffect(() => {
    // StrictMode replays mount effects. Undo the simulated unmount.
    undoWrite.current?.();

    return () => {
      undoWrite.current = writeCache(shown.current);
    };
  }, []);

  const format = request.options.outputFormat ?? 'react';

  useEffect(() => {
    if (current || lastAttempt.current?.loaded !== loaded) {
      lastAttempt.current = { loaded, callbacks };
    }

    if (current && 'error' in current) {
      console.error('[react-shiki] highlight failed', current.error);
    } else if (current) {
      warnEngineConflict(highlighterFactory, {
        highlighter: stableOpts.highlighter,
        engine,
      });
      shown.current = { cache, ...current, format };
    }
  }, [
    cache,
    current,
    format,
    callbacks,
    loaded,
    highlighterFactory,
    stableOpts.highlighter,
    engine,
  ]);

  const previous = shown.current;

  return (
    current?.result ??
    (previous?.format === format ? previous.result : null)
  );
};
