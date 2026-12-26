import { Fragment, jsx, jsxs } from 'react/jsx-runtime';
import { cloneElement } from 'react';
import type {
  CSSProperties,
  HTMLAttributes,
  ReactElement,
  ReactNode,
} from 'react';
import type { Nodes, Properties } from 'hast';
import { toJsxRuntime } from 'hast-util-to-jsx-runtime';
import { getTokenStyleObject } from 'shiki/core';
import type {
  CodeToHastOptions,
  HighlighterCore,
  ThemedToken,
  TokensResult,
} from 'shiki';

import type { HighlighterOptionsFor, OutputFormat } from './types';
import type { Tokenizer } from './tokenize';

/**
 * Elements of already rendered lines. React skips a line when it gets the
 * same element again. Elements depend on the line's index, so a token array
 * must never move to another line.
 */
export type LineElements = WeakMap<ThemedToken[], ReactElement>;

/**
 * Options supported by the direct token-to-React path (react-shiki options,
 * tokenization options, and `<pre>` options handled here). Anything else—
 * transformers, decorations, or future Shiki HAST options—falls back to
 * `codeToHast`.
 */
const tokenOptions = new Set<string>([
  'cache',
  'colorReplacements',
  'colorsRendering',
  'cssVariablePrefix',
  'customLanguages',
  'data',
  'defaultColor',
  'delay',
  'engine',
  'grammarContextCode',
  'grammarState',
  'highlighter',
  'highlightLineNumbers',
  'includeExplanation',
  'langAlias',
  'mergeWhitespaces',
  'meta',
  'outputFormat',
  'preloadLanguages',
  'rootStyle',
  'showLineNumbers',
  'startingLineNumber',
  'tabindex',
  'tokenizeMaxLineLength',
  'tokenizeTimeLimit',
] satisfies (keyof HighlighterOptionsFor<OutputFormat>)[]);

export const canRenderTokens = (
  options: HighlighterOptionsFor<OutputFormat>
): boolean =>
  options.mergeWhitespaces !== 'never' &&
  Object.entries(options).every(([name, value]) => {
    if (value === undefined || tokenOptions.has(name)) {
      return true;
    }

    if (name === 'transformers' || name === 'decorations') {
      return Array.isArray(value) && value.length === 0;
    }

    if (name === 'mergeSameStyleTokens') {
      return value === false;
    }

    if (name === 'structure') {
      return value === 'classic';
    }

    return false;
  });

/** Shiki's `FontStyle` flags for underline (4) and strikethrough (8) */
const UNDERLINE_OR_STRIKETHROUGH = 12;

const isDecorated = (token: ThemedToken) =>
  // oxlint-disable-next-line eslint/no-bitwise -- fontStyle is a bit set
  Boolean((token.fontStyle ?? 0) & UNDERLINE_OR_STRIKETHROUGH);

/**
 * Shiki's default `mergeWhitespaces`: whitespace joins the token after it,
 * unless that token is underlined or struck through.
 */
const mergeWhitespace = (line: ThemedToken[]): ThemedToken[] => {
  const merged: ThemedToken[] = [];
  let whitespace = '';

  for (const [index, token] of line.entries()) {
    const { content, offset } = token;

    if (isDecorated(token)) {
      if (whitespace) {
        merged.push({ content: whitespace, offset });
      }

      merged.push(token);
      whitespace = '';
    } else if (
      index < line.length - 1 &&
      content !== '' &&
      content.trim() === ''
    ) {
      whitespace += content;
    } else {
      merged.push(
        whitespace ? { ...token, content: whitespace + content } : token
      );
      whitespace = '';
    }
  }

  return merged;
};

const toReact = (tree: Nodes): ReactElement =>
  // oxlint-disable-next-line typescript/no-unsafe-return -- toJsxRuntime returns the global JSX.Element, which React 19's types no longer declare
  toJsxRuntime(tree, { Fragment, jsx, jsxs });

const toReactStyle = (
  styles: Record<string, string>
): CSSProperties | undefined => {
  const names = Object.keys(styles);

  if (names.length === 0) {
    return undefined;
  }

  const reactStyle: Record<string, string | undefined> = {};

  for (const name of names) {
    const reactName = name.startsWith('--')
      ? name
      : name.replaceAll(/-(?<letter>[a-z])/gu, (_, letter: string) =>
          letter.toUpperCase()
        );

    reactStyle[reactName] = styles[name];
  }

  return reactStyle;
};

/** Matches how `toJsxRuntime` passes children: none, one, or an array */
const createElement = (
  type: 'code' | 'span',
  props: HTMLAttributes<HTMLElement>,
  children: ReactNode[],
  key: string
): ReactElement => {
  if (children.length > 1) {
    return jsxs(type, { ...props, children }, key);
  }

  const [child] = children;

  return child === undefined || child === ''
    ? jsx(type, props, key)
    : jsx(type, { ...props, children: child }, key);
};

/**
 * The `<pre>` takes arbitrary attributes and a style string, so it goes
 * through the same HAST conversion Shiki's own output would.
 */
const createPre = (
  { bg, fg, rootStyle, themeName }: TokensResult,
  { meta = {}, tabindex = '0', ...options }: CodeToHastOptions
): ReactElement => {
  const properties: Properties = { class: `shiki ${themeName ?? ''}` };

  const style =
    options.rootStyle ??
    rootStyle ??
    `background-color:${bg};color:${fg}`;

  if (style !== false) {
    properties.style = style;
  }

  if (tabindex !== false && tabindex != null) {
    properties.tabindex = String(tabindex);
  }

  for (const [name, value] of Object.entries<Properties[string]>(meta)) {
    if (!name.startsWith('_')) {
      properties[name] = value;
    }
  }

  return toReact({
    type: 'element',
    tagName: 'pre',
    properties,
    children: [],
  });
};

/**
 * Builds the element tree `toJsxRuntime(codeToHast(…))` would return, straight
 * from Shiki's tokens.
 */
export const renderTokens = (
  result: TokensResult,
  shikiOptions: CodeToHastOptions,
  {
    highlightLineNumbers = [],
    showLineNumbers = false,
    startingLineNumber = 1,
  }: HighlighterOptionsFor<OutputFormat>,
  lineElements: LineElements
): ReactElement => {
  const highlighted = new Set(
    highlightLineNumbers.filter(Number.isInteger)
  );

  const renderLine = (
    line: ThemedToken[],
    index: number
  ): ReactElement => {
    const tokens =
      shikiOptions.mergeWhitespaces === false
        ? line
        : mergeWhitespace(line);

    const className = [
      'line',
      showLineNumbers && 'rs-line-number',
      highlighted.has(startingLineNumber + index) &&
        'rs-highlighted-line',
    ]
      .filter(Boolean)
      .join(' ');

    return createElement(
      'span',
      { className },
      tokens.map((token, position) => {
        const style = toReactStyle(
          token.htmlStyle ?? getTokenStyleObject(token)
        );

        return createElement(
          'span',
          style ? { style } : {},
          [token.content],
          `span-${position}`
        );
      }),
      `span-${index}`
    );
  };

  const lines = result.tokens.flatMap((line, index): ReactNode[] => {
    let element = lineElements.get(line);

    if (!element) {
      element = renderLine(line, index);
      lineElements.set(line, element);
    }

    return index === 0 ? [element] : ['\n', element];
  });

  const codeClassName = [
    showLineNumbers && 'rs-has-line-numbers',
    highlightLineNumbers.length > 0 && 'rs-has-highlighted-lines',
  ]
    .filter(Boolean)
    .join(' ');

  const codeProps: HTMLAttributes<HTMLElement> = {};

  if (codeClassName) {
    codeProps.className = codeClassName;
  }

  if (showLineNumbers && startingLineNumber !== 1) {
    codeProps.style = toReactStyle({
      '--line-start': String(startingLineNumber),
    });
  }

  return jsx(Fragment, {
    // oxlint-disable-next-line react/no-clone-element -- the element was created right here, only to convert its attributes
    children: cloneElement(
      createPre(result, shikiOptions),
      { key: 'pre-0' },
      createElement('code', codeProps, lines, 'code-0')
    ),
  });
};

export const renderReact = (
  highlighter: HighlighterCore,
  code: string,
  shikiOptions: CodeToHastOptions,
  options: HighlighterOptionsFor<OutputFormat>,
  {
    tokenize,
    lineElements,
  }: { tokenize: Tokenizer; lineElements: LineElements }
): ReactElement =>
  canRenderTokens(options)
    ? renderTokens(
        tokenize(highlighter, code, shikiOptions),
        shikiOptions,
        options,
        lineElements
      )
    : toReact(highlighter.codeToHast(code, shikiOptions));
