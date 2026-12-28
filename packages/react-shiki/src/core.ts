import { useCallback } from 'react';
import { useHighlight } from './lib/hook';
import { validateCoreHighlighter } from './bundles/core';
import type { UseShikiHighlighter } from './lib/types';
import { createShikiHighlighterComponent } from './lib/component';
// oxlint-disable-next-line unicorn/prefer-export-from -- `export type … from` here makes tsdown fold the core entry's declarations into the shared .d.mts chunk
import type { ShikiHighlighterProps } from './lib/component';

export { isInlineCode, rehypeInlineCodeProperty } from './lib/plugins';

export type { ShikiHighlighterProps };

export type {
  UseShikiHighlighter,
  Language,
  PreloadLanguage,
  Theme,
  Themes,
  Element,
  EngineName,
  HighlighterOptions,
  HighlighterOptionsFor,
  HighlightCache,
  HighlightResult,
  OutputFormat,
} from './lib/types';

export { createHighlighterCore } from 'shiki/core';

export { createOnigurumaEngine } from 'shiki/engine/oniguruma';

export {
  createJavaScriptRegexEngine,
  createJavaScriptRawEngine,
} from 'shiki/engine/javascript';

export type { LanguageRegistration, TokensResult } from 'shiki/core';

/**
 * Highlight code with shiki (core bundle)
 *
 * @param code - Code to highlight
 * @param lang - Language (bundled or custom)
 * @param theme - Theme (bundled, multi-theme, or custom)
 * @param options - react-shiki options + shiki options
 * @returns Highlighted code as React elements (default), HTML string, or Shiki tokens, based on `outputFormat`
 *
 * @example
 * ```tsx
 * import { createHighlighterCore, createOnigurumaEngine } from 'react-shiki/core';
 *
 *
 * const highlighter = await createHighlighterCore({
 *   themes: [import('@shikijs/themes/github-light'), import('@shikijs/themes/github-dark')],
 *   langs: [import('@shikijs/langs/typescript')],
 *   engine: createOnigurumaEngine(import('shiki/wasm'))
 * });
 *
 * const highlighted = useShikiHighlighter(
 *   'const x = 1;',
 *   'typescript',
 *   {
 *     light: 'github-light',
 *     dark: 'github-dark'
 *   },
 *   { highlighter }
 * );
 * ```
 *
 * Core bundle (minimal). For plug-and-play: `react-shiki` or `react-shiki/web`
 */
export const useShikiHighlighter: UseShikiHighlighter = (
  code,
  lang,
  themeInput,
  options = {}
) => {
  const highlighter = validateCoreHighlighter(options.highlighter);

  return useHighlight(
    code,
    lang,
    themeInput,
    {
      ...options,
      highlighter,
    },
    useCallback(async () => highlighter, [highlighter])
  );
};

/**
 * ShikiHighlighter component using a custom highlighter.
 * Requires a highlighter to be provided.
 */
export const ShikiHighlighter =
  // oxlint-disable-next-line eslint/no-inline-comments -- the #__PURE__ annotation lets bundlers drop the component when only the hook is used
  /*#__PURE__*/ createShikiHighlighterComponent(useShikiHighlighter);

export default ShikiHighlighter;
