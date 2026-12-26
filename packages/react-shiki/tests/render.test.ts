import { Fragment, jsx, jsxs } from 'react/jsx-runtime';
import { isValidElement } from 'react';
import type { ReactElement, ReactNode } from 'react';
import type { Root } from 'hast';
import * as fc from 'fast-check';
import { toJsxRuntime } from 'hast-util-to-jsx-runtime';
import { createHighlighter } from 'shiki';
import type { HighlighterCore, ShikiTransformer } from 'shiki';
import { beforeAll, describe, expect, it } from 'vitest';
import { resolveTheme } from '../src/lib/theme';
import { buildShikiOptions } from '../src/lib/options';
import { canRenderTokens, renderReact } from '../src/lib/render';
import { createTokenizer } from '../src/lib/tokenize';
import type { HighlighterOptions, Theme, Themes } from '../src/lib/types';
import {
  edgeCases,
  optionSets,
  samples,
  supports,
  themeInputs,
} from './samples';

const marker: ShikiTransformer = {
  name: 'marker',
  span(node) {
    node.properties['data-token'] = '';
  },
};

let highlighter: HighlighterCore;

beforeAll(async () => {
  highlighter = await createHighlighter({
    langs: Object.keys(samples),
    themes: Object.values(themeInputs).flatMap(
      (theme) => resolveTheme(theme).themesToLoad
    ),
  });
});

const hastToReact = (tree: Root): ReactElement =>
  // oxlint-disable-next-line typescript/no-unsafe-return -- toJsxRuntime returns the global JSX.Element, which React 19's types no longer declare
  toJsxRuntime(tree, { Fragment, jsx, jsxs });

const renderBothWays = (
  code: string,
  language: string,
  theme: Theme | Themes,
  options: HighlighterOptions
) => {
  const shikiOptions = buildShikiOptions(
    language,
    resolveTheme(theme),
    options
  );

  return {
    actual: renderReact(highlighter, code, shikiOptions, options, {
      tokenize: createTokenizer(),
      lineElements: new WeakMap(),
    }),
    fromHast: hastToReact(highlighter.codeToHast(code, shikiOptions)),
  };
};

const childrenOf = (node: ReactNode): ReactNode[] =>
  isValidElement<{ children?: ReactNode[] | ReactNode }>(node)
    ? [node.props.children].flat()
    : [];

const linesOf = (root: ReactElement) =>
  childrenOf(root)
    .flatMap(childrenOf)
    .flatMap(childrenOf)
    .filter((child) => isValidElement(child));

describe('rendering from tokens matches rendering from Shiki’s HAST', () => {
  describe.each(Object.entries(themeInputs))(
    'theme: %s',
    (name, theme) => {
      it.each(
        Object.entries(optionSets).filter(([, options]) =>
          supports(name, options)
        )
      )('%s', (_, options) => {
        for (const [language, code] of Object.entries(samples)) {
          const { actual, fromHast } = renderBothWays(
            code,
            language,
            theme,
            options
          );

          expect(actual).toStrictEqual(fromHast);
        }
      });
    }
  );

  it.each(Object.entries(edgeCases))('%s', (_, code) => {
    for (const theme of Object.values(themeInputs)) {
      const { actual, fromHast } = renderBothWays(code, 'tsx', theme, {
        showLineNumbers: true,
      });

      expect(actual).toStrictEqual(fromHast);
    }
  });

  it('any code, theme and options', async () => {
    const fragments = [
      ...Object.values(samples).flatMap((code) => code.split(' ')),
      ...Object.values(edgeCases),
      '/*',
      '*/',
      '`',
      '${',
      '}',
      ' ',
      '\n',
      '\t',
    ];

    await fc.assert(
      fc.property(
        fc
          .array(fc.constantFrom(...fragments), { maxLength: 40 })
          .map((parts) => parts.join(' ')),
        fc.constantFrom(...Object.keys(samples)),
        fc.constantFrom(...Object.entries(themeInputs)),
        fc.constantFrom(...Object.values(optionSets)),
        (code, language, [name, theme], options) => {
          fc.pre(supports(name, options));

          const { actual, fromHast } = renderBothWays(
            code,
            language,
            theme,
            options
          );

          expect(actual).toStrictEqual(fromHast);
        }
      ),
      { numRuns: 300 }
    );
  });
});

describe(canRenderTokens, () => {
  it.each<[string, HighlighterOptions]>([
    ['transformers', { transformers: [marker] }],
    ['decorations', { decorations: [{ start: 0, end: 1 }] }],
    ['inline structure', { structure: 'inline' }],
    ['split whitespace', { mergeWhitespaces: 'never' }],
    ['merged styles', { mergeSameStyleTokens: true }],
  ])('leaves %s to Shiki', (_, options) => {
    expect(canRenderTokens(options)).toBe(false);
  });

  it('leaves options it does not know to Shiki', () => {
    const withTrue = { delay: 0, fromAFutureShiki: true };
    const withFalse = { delay: 0, fromAFutureShiki: false };
    const withEmptyArray = { delay: 0, fromAFutureShiki: [] };

    expect(canRenderTokens(withTrue)).toBe(false);
    expect(canRenderTokens(withFalse)).toBe(false);
    expect(canRenderTokens(withEmptyArray)).toBe(false);
  });

  it('renders from tokens with every option that only changes them', () => {
    const options: Required<
      Omit<
        HighlighterOptions,
        | 'decorations'
        | 'mergeSameStyleTokens'
        | 'structure'
        | 'transformers'
      >
    > = {
      cache: new Map(),
      colorReplacements: {},
      colorsRendering: 'css-vars',
      cssVariablePrefix: '--a-',
      // oxlint-disable-next-line typescript/no-deprecated -- deprecated, but still honored
      customLanguages: {
        name: 'a',
        scopeName: 'a',
        patterns: [],
        repository: {},
      },
      data: {},
      defaultColor: 'dark',
      delay: 10,
      engine: 'javascript',
      grammarContextCode: '',
      grammarState: highlighter.getLastGrammarState('a', {
        lang: 'tsx',
        theme: 'github-dark',
      }),
      highlighter,
      highlightLineNumbers: [1],
      includeExplanation: true,
      langAlias: {},
      mergeWhitespaces: true,
      meta: {},
      outputFormat: 'react',
      preloadLanguages: 'tsx',
      rootStyle: '',
      showLineNumbers: true,
      startingLineNumber: 2,
      tabindex: 1,
      tokenizeMaxLineLength: 100,
      tokenizeTimeLimit: 100,
    };

    expect(canRenderTokens(options)).toBe(true);
  });

  it.each<[string, HighlighterOptions]>([
    ['no options', {}],
    ['react-shiki options', { showLineNumbers: true, delay: 50 }],
    ['empty lists', { transformers: [], decorations: [] }],
    ['classic structure', { structure: 'classic' }],
    [
      'unset options',
      { structure: undefined, mergeSameStyleTokens: false },
    ],
  ])('renders %s from tokens', (_, options) => {
    expect(canRenderTokens(options)).toBe(true);
  });
});

describe('growing code', () => {
  it('reuses the elements of finished lines, so React skips them', () => {
    const shikiOptions = buildShikiOptions(
      'tsx',
      resolveTheme('github-dark'),
      {}
    );

    const reuse = {
      tokenize: createTokenizer(),
      lineElements: new WeakMap(),
    };

    const [, before, after] = ['a', 'a\nb', 'a\nbc\nd'].map((code) =>
      linesOf(renderReact(highlighter, code, shikiOptions, {}, reuse))
    );

    expect(before).toHaveLength(2);
    expect(after).toHaveLength(3);
    expect(after?.[0]).toBe(before?.[0]);
    expect(after?.[1]).not.toBe(before?.[1]);
  });
});
