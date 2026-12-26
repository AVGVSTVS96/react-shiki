import { clsx } from 'clsx';

import type {
  HighlighterOptions,
  Language,
  OutputFormat,
  Theme,
  Themes,
  UseShikiHighlighter,
} from './types';
import { renderPlainCode } from './render';
import { forwardRef } from 'react';
import { useComponentStyles } from './styles';

let warnedTokensOutputFormat = false;

/**
 * The component's props exclude `outputFormat: 'tokens'`, but plain-JS
 * callers can still pass it. Tokens are not renderable React children,
 * so fall back to 'react' instead of crashing the render.
 */
const resolveOutputFormat = (
  outputFormat: OutputFormat | undefined
): HighlighterOptions['outputFormat'] => {
  if (outputFormat !== 'tokens') {
    return outputFormat;
  }

  if (!warnedTokensOutputFormat) {
    warnedTokensOutputFormat = true;
    console.warn(
      "[react-shiki] outputFormat 'tokens' is only supported by the useShikiHighlighter hook, falling back to 'react'"
    );
  }

  return 'react';
};

/**
 * Props for the ShikiHighlighter component
 */
export interface ShikiHighlighterProps extends HighlighterOptions {
  /**
   * The programming language for syntax highlighting
   * Supports custom textmate grammar objects in addition to Shiki's bundled languages
   * @see https://shiki.style/languages
   */
  language: Language;

  /**
   * The code to be highlighted
   */
  children: string;

  /** Content shown before the first highlight. Defaults to plain code.
   * Pass null to leave the code area empty while loading.
   */
  fallback?: React.ReactNode;

  /**
   * The color theme or themes for syntax highlighting
   * Supports single, dual, or multiple themes
   * Supports custom textmate theme objects in addition to Shiki's bundled themes
   *
   * @example
   * theme='github-dark' // single theme
   * theme={{ light: 'github-light', dark: 'github-dark' }} // multi-theme
   *
   * @see https://shiki.style/themes
   */
  theme: Theme | Themes;

  /**
   * Controls the application of default styles to the generated code blocks
   *
   * Default styles include padding, overflow handling, border radius, language label styling, and font settings
   * @default true
   */
  addDefaultStyles?: boolean;

  /**
   * Add custom inline styles to the generated code block
   */
  style?: React.CSSProperties;

  /**
   * Add custom inline styles to the language label
   */
  langStyle?: React.CSSProperties;

  /**
   * Add custom CSS class names to the generated code block
   */
  className?: string;

  /**
   * Add custom CSS class names to the language label
   */
  langClassName?: string;

  /**
   * Whether to show the language label
   * @default true
   */
  showLanguage?: boolean;

  /**
   * The HTML element that wraps the generated code block.
   * @default 'div'
   */
  as?: React.ElementType;
}

/**
 * Base ShikiHighlighter component factory.
 * This creates a component that uses the provided hook implementation.
 */
export const createShikiHighlighterComponent = (
  useShikiHighlighterImpl: UseShikiHighlighter
) =>
  forwardRef<HTMLElement, ShikiHighlighterProps>(
    // oxlint-disable-next-line react/display-name -- naming the render function would change the name React DevTools shows for the published component
    (
      {
        language,
        theme,
        addDefaultStyles = true,
        style,
        langStyle,
        className,
        langClassName,
        showLanguage = true,
        children: code,
        fallback,
        as: Element = 'div',
        outputFormat,
        ...options
      },
      ref
    ) => {
      // Kept inside the component so hook-only bundles can tree-shake it
      // together with the component CSS.
      useComponentStyles();

      const displayLanguageId =
        typeof language === 'object'
          ? language.name || null
          : language?.trim() || null;

      const highlightedCode = useShikiHighlighterImpl(
        code,
        language,
        theme,
        {
          ...options,
          outputFormat: resolveOutputFormat(outputFormat),
        }
      );

      const content = (): React.ReactNode => {
        if (highlightedCode === null) {
          if (fallback !== undefined) {
            return fallback;
          }

          const plain = renderPlainCode(code, options);

          return outputFormat === 'html' ? (
            <div data-slot="content">{plain}</div>
          ) : (
            plain
          );
        }

        return typeof highlightedCode === 'string' ? (
          <div
            data-slot="content"
            // oxlint-disable-next-line react/no-danger -- only Shiki's HTML reaches this branch
            dangerouslySetInnerHTML={{ __html: highlightedCode }}
          />
        ) : (
          highlightedCode
        );
      };

      return (
        <Element
          ref={ref}
          data-testid="shiki-container"
          data-slot="container"
          className={clsx(
            'rs-root',
            'not-prose',
            addDefaultStyles && 'rs-default-styles',
            className
          )}
          style={style}
        >
          {showLanguage && displayLanguageId ? (
            <span
              data-slot="language-label"
              className={clsx('rs-language-label', langClassName)}
              style={langStyle}
            >
              {displayLanguageId}
            </span>
          ) : null}
          {content()}
        </Element>
      );
    }
  );
