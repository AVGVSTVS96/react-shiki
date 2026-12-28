import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { jsx, jsxs, Fragment } from 'react/jsx-runtime';
import { toJsxRuntime } from 'hast-util-to-jsx-runtime';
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
  TimeoutState,
} from './types';

import { throttleHighlighting, useStableValue } from './utils';
import { useFeatureStyles } from './styles';
import {
  getEmbeddedLanguages,
  resolveLanguage,
  resolveLoadedLanguage,
} from './language';
import { resolveTheme } from './theme';
import { resolveEngine } from './engine';
import { buildShikiOptions } from './options';

function highlight<F extends OutputFormat>(
  highlighter: HighlighterCore,
  code: string,
  outputFormat: F | undefined,
  shikiOptions: CodeToHastOptions
): HighlightResultMap[F] {
  const format = outputFormat ?? 'react';

  const language = resolveLoadedLanguage(
    shikiOptions.lang,
    highlighter.getLoadedLanguages()
  );

  const options = { ...shikiOptions, lang: language };

  const outputs = {
    react: (): ReactElement =>
      // oxlint-disable-next-line typescript/no-unsafe-return -- toJsxRuntime returns the global JSX.Element, which React 19's types no longer declare
      toJsxRuntime(highlighter.codeToHast(code, options), {
        jsx,
        jsxs,
        Fragment,
      }),
    html: () => highlighter.codeToHtml(code, options),
    tokens: () => highlighter.codeToTokens(code, options),
  } satisfies { [K in OutputFormat]: () => HighlightResultMap[K] };

  // Untyped callers can supply an unknown format. Fall back to React.
  const render = Object.hasOwn(outputs, format)
    ? outputs[format]
    : outputs.react;

  // oxlint-disable-next-line typescript/no-unsafe-type-assertion, anti-slop/require-safety-comment-for-type-assertion -- outputs[format] returns HighlightResultMap[format], and TS can't tie format to the generic F
  return render() as HighlightResultMap[F];
}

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
    };
  }, [stableLang, stableTheme, stableOpts]);

  const format = stableOpts.outputFormat ?? 'react';
  const hasCache = Boolean(cache);

  const cacheScope = useMemo(
    () =>
      hasCache
        ? JSON.stringify([
            format,
            resolved.shikiOptions,
            stableOpts.startingLineNumber,
            stableOpts.highlightLineNumbers,
          ])
        : undefined,
    [format, hasCache, resolved, stableOpts]
  );

  const cacheKey = cacheScope && `${cacheScope}\n${code}`;

  const [highlighted, setHighlighted] = useState(() => ({
    format,
    result: readCache<F>(cache, cacheKey),
  }));

  const shown = useRef({ key: cacheKey, result: highlighted.result });

  useEffect(
    () => () => {
      const { key, result } = shown.current;

      if (key && result !== null && result !== '') {
        cacheRef.current?.set(key, result);
      }
    },
    []
  );

  const timeoutControl = useRef<TimeoutState>({
    nextAllowedTime: 0,
    timeoutId: undefined,
  });

  // Factory is invoked imperatively; its identity is not semantic, so it must
  // not invalidate the effect on every render. See issue #161.
  const highlighterFactoryRef = useRef(highlighterFactory);
  highlighterFactoryRef.current = highlighterFactory;

  useEffect((): (() => void) | undefined => {
    const { languageId, langsToLoad, themesToLoad, shikiOptions } =
      resolved;

    if (!languageId) {
      return undefined;
    }

    let active = true;
    const timeouts = timeoutControl.current;

    const show = (result: HighlightResultMap[F]) => {
      if (shown.current.result !== result) {
        setHighlighted({ format, result });
      }

      shown.current = { key: cacheKey, result };
    };

    const run = async () => {
      try {
        const highlighter = await (stableOpts.highlighter ??
          highlighterFactoryRef.current(
            langsToLoad,
            themesToLoad,
            resolveEngine(stableOpts.engine)
          ));

        if (!active) {
          return;
        }

        if (!stableOpts.highlighter) {
          const embedded = getEmbeddedLanguages(
            code,
            languageId,
            highlighter
          );

          if (embedded.length > 0) {
            await highlighter.loadLanguage(...embedded);
          }
        }

        if (active) {
          show(
            highlight(
              highlighter,
              code,
              stableOpts.outputFormat,
              shikiOptions
            )
          );
        }
      } catch (error) {
        if (active) {
          console.error('[react-shiki] highlight failed', error);
        }
      }
    };

    const cached = readCache<F>(cacheRef.current, cacheKey);

    if (cached !== null) {
      show(cached);
    } else if (stableOpts.delay) {
      throttleHighlighting(run, timeoutControl, stableOpts.delay);
    } else {
      void run();
    }

    return () => {
      active = false;
      clearTimeout(timeouts.timeoutId);
    };
  }, [code, cacheKey, format, resolved, stableOpts]);

  return highlighted.format === format ? highlighted.result : null;
};
