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
  PreloadLanguage,
  Theme,
  Themes,
} from './types';

import { useHydrated, useStableValue } from './utils';
import { cacheScope, readCache } from './cache';
import { useFeatureStyles } from './styles';
import {
  findLoadedHighlighter,
  loadHighlighter,
  warnEngineConflict,
} from './highlighter';
import { resolveLanguage, resolveLoadedLanguage } from './language';
import { renderReact } from './render';
import type { LineElements } from './render';
import { resolveTheme } from './theme';
import { createTokenizer } from './tokenize';
import type { Tokenizer } from './tokenize';
import { buildShikiOptions } from './options';

type RenderOptions = Pick<
  CodeToHastOptions,
  'transformers' | 'decorations'
>;

interface HighlightRequest<F extends OutputFormat> {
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
  callbacks: RenderOptions;
  loaded?: LoadedHighlight<F>;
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
  const { cache, transformers, decorations, engine, ...rest } =
    optionsInput ?? {};

  const callbacks = useStableValue({ transformers, decorations });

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
    meta,
    rootStyle,
    tabindex,
    ...tokenOptions
  } = stableOpts;

  const inputs = useStableValue(tokenOptions);

  // Presentation changes can reuse tokens. After an interrupted render the
  // tokenizer checks the grammar, themes and source prefix before resuming.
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

  const shown = useRef<ShownHighlight<F> | undefined>(undefined);
  const isHydrated = useHydrated();
  const [loaded, setLoaded] = useState<LoadedHighlight<F>>();

  const current = useMemo(() => {
    if (!isHydrated || !request.resolved.languageId) {
      return null;
    }

    const cached = readCache<F>(cache, request.cacheKey);

    if (cached !== null) {
      return { result: cached, cacheKey: request.cacheKey };
    }

    // A completed load consumes the latest callbacks. A later change waits
    // for the next tick, even when only an inline callback has changed.
    const previous = shown.current;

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

  const lastWrite = useRef<
    { cache: HighlightCache; key: string } | undefined
  >(undefined);

  useEffect(() => {
    // StrictMode immediately replays mount effects. Undo only our own write.
    const entry = lastWrite.current;

    if (entry?.cache instanceof Map) {
      entry.cache.delete(entry.key);
    }

    lastWrite.current = undefined;

    return () => {
      const {
        cache: target,
        cacheKey: key,
        result,
      } = shown.current ?? {};

      if (
        target &&
        key &&
        result != null &&
        result !== '' &&
        target.get(key) === undefined
      ) {
        target.set(key, result);
        lastWrite.current = { cache: target, key };
      }
    };
  }, []);

  const format = request.options.outputFormat ?? 'react';

  useEffect(() => {
    if (current && 'error' in current) {
      console.error('[react-shiki] highlight failed', current.error);
    } else if (current) {
      warnEngineConflict(highlighterFactory, {
        highlighter: stableOpts.highlighter,
        engine,
      });
      shown.current = { cache, ...current, format, callbacks, loaded };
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
