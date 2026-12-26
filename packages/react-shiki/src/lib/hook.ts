import { useEffect, useMemo, useReducer, useRef } from 'react';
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
  { code, resolved, options }: HighlightRequest<F>
): HighlightResultMap[F] => {
  const format: OutputFormat = options.outputFormat ?? 'react';

  const shikiOptions = {
    ...resolved.shikiOptions,
    lang: resolveLoadedLanguage(
      resolved.languageId,
      highlighter.getLoadedLanguages()
    ),
  };

  const outputs = {
    react: () =>
      renderReact(highlighter, code, shikiOptions, options, resolved),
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

interface ShownHighlight<F extends OutputFormat> {
  request: HighlightRequest<F> | undefined;
  result: HighlightResult<F>;
}

export const useHighlight = <F extends OutputFormat = 'react'>(
  code: string,
  lang: Language,
  themeInput: Theme | Themes,
  optionsInput: HighlighterOptionsFor<F> | undefined,
  highlighterFactory: HighlighterFactory
): HighlightResult<F> => {
  const { cache, ...rest } = optionsInput ?? {};
  const cacheRef = useRef(cache);
  cacheRef.current = cache;

  // This hook owns the line-number/highlight output, so it also owns the
  // corresponding styles. The primitive boolean limits effect reruns.
  useFeatureStyles(
    Boolean(rest.showLineNumbers || rest.highlightLineNumbers?.length)
  );

  const stableLang = useStableValue(lang);
  const stableTheme = useStableValue(themeInput);
  const stableOpts = useStableValue(rest);

  const resolved = useMemo(() => {
    const { languageId, langsToLoad } = resolveLanguage(
      stableLang,
      // oxlint-disable-next-line typescript/no-deprecated -- the hook still honors its own deprecated prop
      stableOpts.customLanguages,
      stableOpts.langAlias,
      stableOpts.preloadLanguages
    );

    const theme = resolveTheme(stableTheme);

    const shikiOptions = buildShikiOptions(languageId, theme, stableOpts);

    return {
      languageId,
      langsToLoad,
      themesToLoad: theme.themesToLoad,
      shikiOptions,
      // Growing code reuses its finished lines until any option changes. Both
      // are written during render, which is safe: they only save work, and
      // the tokenizer starts over when the code no longer matches.
      tokenize: createTokenizer(),
      lineElements: new WeakMap(),
    };
  }, [stableLang, stableTheme, stableOpts]);

  const hasCache = Boolean(cache);

  const cacheScope = useMemo(
    () =>
      hasCache
        ? JSON.stringify([
            stableOpts.outputFormat ?? 'react',
            resolved.shikiOptions,
            stableOpts.startingLineNumber,
            stableOpts.highlightLineNumbers,
          ])
        : undefined,
    [hasCache, resolved, stableOpts]
  );

  const cacheKey = cacheScope && `${cacheScope}\n${code}`;

  const request = useMemo(
    (): HighlightRequest<F> => ({
      code,
      cacheKey,
      resolved,
      options: stableOpts,
    }),
    [code, cacheKey, resolved, stableOpts]
  );

  // Factory is invoked imperatively; its identity is not semantic, so it must
  // not invalidate the effect on every render. See issue #161.
  const highlighterFactoryRef = useRef(highlighterFactory);
  highlighterFactoryRef.current = highlighterFactory;

  const shown = useRef<ShownHighlight<F>>({
    request: undefined,
    result: null,
  });

  const [, rerender] = useReducer((renders: number) => renders + 1, 0);

  const isHydrated = useHydrated();

  // Skip synchronous rendering when `delay` is set (keeps mount work
  // cancellable) or user transformers are supplied (avoids running user
  // callbacks during speculative renders).
  const canHighlightNow =
    !stableOpts.delay && !stableOpts.transformers?.length;

  // Highlight synchronously during render when the highlighter, languages,
  // and themes are already loaded. Falls back to the effect when anything
  // must load or fails.
  const immediate = useMemo((): HighlightResult<F> => {
    if (!isHydrated || !request.resolved.languageId) {
      return null;
    }

    const cached = readCache<F>(cacheRef.current, request.cacheKey);

    if (cached !== null || !canHighlightNow) {
      return cached;
    }

    try {
      const highlighter = findLoadedHighlighter(
        request.code,
        request.resolved,
        request.options,
        highlighterFactoryRef.current
      );

      return highlighter ? highlight(highlighter, request) : null;
    } catch {
      return null;
    }
  }, [request, isHydrated, canHighlightNow, highlighterFactoryRef]);

  const timeoutControl = useRef<TimeoutState>({
    nextAllowedTime: 0,
    timeoutId: undefined,
  });

  const strictModeCachedKey = useRef<string | undefined>(undefined);

  useEffect(() => {
    const replayKey = strictModeCachedKey.current;

    if (replayKey !== undefined) {
      strictModeCachedKey.current = undefined;

      if (cacheRef.current instanceof Map) {
        cacheRef.current.delete(replayKey);
      }
    }

    return () => {
      const { request: shownRequest, result } = shown.current;

      if (
        shownRequest?.cacheKey &&
        result !== null &&
        result !== '' &&
        cacheRef.current?.get(shownRequest.cacheKey) === undefined
      ) {
        cacheRef.current?.set(shownRequest.cacheKey, result);
        strictModeCachedKey.current = shownRequest.cacheKey;
      }
    };
  }, []);

  useEffect(() => {
    const timeouts = timeoutControl.current;
    const { delay } = request.options;
    let isCurrent = true;

    const run = async () => {
      try {
        const highlighter = await loadHighlighter(
          request.code,
          request.resolved,
          request.options,
          highlighterFactoryRef.current
        );

        if (isCurrent) {
          shown.current = {
            request,
            result: highlight(highlighter, request),
          };
          rerender();
        }
      } catch (error) {
        console.error('[react-shiki] highlight failed', error);
      }
    };

    if (immediate !== null) {
      shown.current = { request, result: immediate };
    } else if (
      isHydrated &&
      request.resolved.languageId &&
      shown.current.request !== request
    ) {
      if (delay) {
        throttleHighlighting(run, timeoutControl, delay);
      } else {
        void run();
      }
    }

    return () => {
      isCurrent = false;
      clearTimeout(timeouts.timeoutId);
    };
  }, [request, immediate, isHydrated, highlighterFactoryRef]);

  const fallback =
    (shown.current.request?.options.outputFormat ?? 'react') ===
    (request.options.outputFormat ?? 'react')
      ? shown.current.result
      : null;

  return immediate ?? fallback;
};
