import type {
  Awaitable,
  BundledHighlighterOptions,
  BundledLanguage,
  BundledTheme,
  CodeOptionsMultipleThemes,
  CodeToHastOptions,
  Highlighter,
  HighlighterCore,
  LanguageInput,
  LanguageRegistration,
  RegexEngine,
  SpecialLanguage,
  StringLiteralUnion,
  ThemeRegistrationAny,
  TokensResult,
} from 'shiki';

import type { ReactElement } from 'react';

import type { Element as HastElement } from 'hast';

/**
 * HTML Element, use to type `node` from react-markdown
 */
type Element = HastElement;

/**
 * A Shiki BundledLanguage or a custom textmate grammar object
 * @see https://shiki.style/languages
 */
type Language =
  | LanguageRegistration
  | StringLiteralUnion<BundledLanguage>
  | SpecialLanguage
  | undefined;

/**
 * A `preloadLanguages` entry: a bundled language id, a custom grammar
 * object, or a dynamic grammar import (shiki's `LanguageInput`), e.g.
 * `() => import('../langs/mcfunction.json')`
 */
type PreloadLanguage = Language | LanguageInput;

// oxlint-disable-next-line typescript/ban-types -- string & {} keeps 'dark' and 'light' in editor autocomplete
type MultiThemeKey = 'dark' | 'light' | (string & {});

/**
 * A Shiki BundledTheme or a custom textmate theme object
 * @see https://shiki.style/themes
 */
type Theme = ThemeRegistrationAny | StringLiteralUnion<BundledTheme>;

/**
 * A map of color names to themes.
 * This allows you to specify multiple themes for the generated code.
 * Supports custom textmate theme objects in addition to Shiki's bundled themes
 *
 * @example
 * ```ts
 * useShikiHighlighter(code, language, {
 *   light: 'github-light',
 *   dark: 'github-dark',
 *   dim: 'github-dark-dimmed'
 * })
 * ```
 *
 * @see https://shiki.style/guide/dual-themes
 */
type Themes = {
  [Key in MultiThemeKey]: Theme;
};

/**
 * Named RegExp engines that react-shiki creates and caches internally.
 */
type EngineName = 'javascript' | 'oniguruma';

/**
 * Configuration options specific to react-shiki
 */
interface ReactShikiOptions {
  /**
   * Minimum time (in milliseconds) between highlight operations.
   * @default undefined (no throttling)
   */
  delay?: number;

  /**
   * RegExp engine for syntax highlighting.
   * - 'oniguruma': compiled WebAssembly engine, maximum grammar support
   * - 'javascript': pure-JS engine, no WASM fetch, faster startup
   *
   * Each bundle shares the first engine it loads. Later conflicting
   * choices are ignored and produce a warning in development.
   * Named engines are created lazily and cached by react-shiki, so they
   * are safe to pass inline. A custom engine instance is also accepted;
   * create it once at module scope, as a new instance on every render
   * re-triggers highlighting.
   * @default 'javascript' (skips unsupported patterns)
   */
  engine?: EngineName | Awaitable<RegexEngine>;

  /**
   * Custom textmate grammars to be preloaded for highlighting.
   * @deprecated Use preloadLanguages instead.
   */
  customLanguages?: LanguageRegistration | LanguageRegistration[];

  /**
   * Preload custom grammars or bundled languages.
   * Supports custom textmate grammars, replaces deprecated `customLanguages`
   *
   * Full/web bundles also accept dynamic grammar imports, keeping custom
   * grammars out of the main bundle. Define them at module scope, preferring
   * getters: a fresh getter each render re-triggers highlighting, while
   * swapping a bare promise at runtime is not detected.
   *
   * @example
   * const preload = [() => import('../langs/mcfunction.json')];
   */
  preloadLanguages?: PreloadLanguage | PreloadLanguage[];

  /**
   * Output format for the highlighted code.
   * - 'react': Returns React nodes (default, safer)
   * - 'html': Returns HTML string (rendered via dangerouslySetInnerHTML)
   *
   * The hook additionally accepts 'tokens' (experimental) to return raw
   * Shiki tokens for custom rendering. It is deliberately excluded here
   * and only enters through the hook's generic signature, so option
   * objects typed with this interface keep the classic return type.
   * @default 'react'
   */
  outputFormat?: 'react' | 'html';

  /**
   * Custom Shiki highlighter instance to use instead of the default one.
   * Keeps bundle small by only importing specified languages/themes.
   * Can be either a Highlighter or HighlighterCore instance.
   *
   * @example
   * import {
   *   createHighlighterCore,
   *   createOnigurumaEngine,
   *   useShikiHighlighter
   * } from "react-shiki";
   *
   * const customHighlighter = await createHighlighterCore({
   *   themes: [
   *     import('@shikijs/themes/nord')
   *   ],
   *   langs: [
   *     import('@shikijs/langs/javascript'),
   *     import('@shikijs/langs/typescript')
   *   ],
   *   engine: createOnigurumaEngine(import('shiki/wasm'))
   * });
   *
   * const highlightedCode = useShikiHighlighter(code, language, theme, {
   *   highlighter: customHighlighter,
   * });
   */
  highlighter?: Highlighter | HighlighterCore;

  /**
   * Keeps highlighted output across unmounts, so remounting unchanged code
   * paints on its first render without highlighting again. Pass a `Map` you
   * own, shared by every highlighter that should reuse results, and
   * `clear()` it when the content it holds goes away. Output is stored on
   * unmount, so partial code from streaming never lands in it.
   *
   * @example
   * const cache = new Map();
   *
   * <ShikiHighlighter cache={cache} language="ts" theme="nord">
   *   {code}
   * </ShikiHighlighter>
   */
  cache?: HighlightCache;

  /**
   * Whether to show line numbers
   * @default false
   */
  showLineNumbers?: boolean;

  /**
   * Starting line number (when showLineNumbers is true)
   * @default 1
   */
  startingLineNumber?: number;

  /**
   * Displayed line numbers to highlight
   */
  highlightLineNumbers?: number[];
}

/**
 * Configuration options for the syntax highlighter
 * Extends CodeToHastOptions to allow passing any Shiki options directly
 */
interface HighlighterOptions
  extends
    ReactShikiOptions,
    Pick<
      CodeOptionsMultipleThemes<BundledTheme>,
      'defaultColor' | 'cssVariablePrefix' | 'colorsRendering'
    >,
    Omit<CodeToHastOptions, 'lang' | 'theme' | 'themes'>,
    Pick<BundledHighlighterOptions<string, string>, 'langAlias'> {}

/**
 * State for the throttling logic
 */
interface TimeoutState {
  /**
   * Id of the timeout that is currently scheduled
   */
  timeoutId: NodeJS.Timeout | undefined;
  /**
   * Next time when the timeout can be scheduled
   */
  nextAllowedTime: number;
}

/**
 * Supported output formats and their corresponding result shapes.
 */
type OutputFormat = 'react' | 'html' | 'tokens';

interface HighlightResultMap {
  react: ReactElement;
  html: string;
  tokens: TokensResult;
}

/**
 * Where highlighted output is kept between mounts; a `Map` satisfies it.
 */
type HighlightCache = Pick<
  Map<string, HighlightResultMap[OutputFormat]>,
  'get' | 'set'
>;

type HighlightResult<F extends OutputFormat = 'react'> =
  | HighlightResultMap[F]
  | null;

/**
 * Per-call options shape: every highlighter option except `outputFormat`,
 * plus a narrowed `outputFormat?: F` so the return type can be inferred
 * from the format the caller actually passes.
 *
 * This is the only place 'tokens' is accepted. Keeping it out of
 * `HighlighterOptions` means values typed with that interface infer
 * `F = 'react' | 'html'` and keep their pre-tokens return type.
 */
type HighlighterOptionsFor<F extends OutputFormat> = Omit<
  HighlighterOptions,
  'outputFormat'
> & {
  /**
   * Output format for the highlighted code.
   * - 'react': Returns React nodes (default, safer)
   * - 'html': Returns HTML string (rendered via dangerouslySetInnerHTML)
   * - 'tokens': Returns raw Shiki tokens (`useShikiHighlighter` hook only)
   * @default 'react'
   */
  outputFormat?: F;
};

type HighlighterFactory = (
  langsToLoad: PreloadLanguage[],
  themesToLoad: Theme[],
  engine?: Awaitable<RegexEngine>
) => Promise<Highlighter | HighlighterCore>;

export type UseShikiHighlighter = <F extends OutputFormat = 'react'>(
  code: string,
  lang: Language,
  themeInput: Theme | Themes,
  options?: HighlighterOptionsFor<F>
) => HighlightResult<F>;

export type {
  Language,
  PreloadLanguage,
  Theme,
  Themes,
  Element,
  EngineName,
  TimeoutState,
  HighlighterOptions,
  HighlighterOptionsFor,
  HighlightCache,
  HighlightResult,
  HighlightResultMap,
  OutputFormat,
  HighlighterFactory,
};
