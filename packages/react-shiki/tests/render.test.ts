import { Fragment, jsx, jsxs } from 'react/jsx-runtime';
import type { ReactElement } from 'react';
import type { Root } from 'hast';
import * as fc from 'fast-check';
import { toJsxRuntime } from 'hast-util-to-jsx-runtime';
import { createCssVariablesTheme, createHighlighter } from 'shiki';
import type { HighlighterCore, ShikiTransformer } from 'shiki';
import { beforeAll, describe, expect, it } from 'vitest';
import { resolveTheme } from '../src/lib/theme';
import { buildShikiOptions } from '../src/lib/options';
import { canRenderTokens, renderReact } from '../src/lib/render';
import type { HighlighterOptions, Theme, Themes } from '../src/lib/types';

const samples = {
  tsx: `/** Adds. */\nexport const add = <T,>(a: T, b?: number) => {\n\n\treturn <p className="x">{\`\${a} – \${b}\`}</p>;  \n};\n`,
  python: `@dataclass\nclass A:\n    """Doc\n    string"""\n    async def f(self, x: int = 1) -> str:\n        return f"{x!r:>10}"  # note`,
  markdown: `# Title\n\n**bold** _it_ ~~gone~~ [link](https://shiki.style)\n\n\`\`\`tsx\nconst a = 1;\n\`\`\`\n`,
  css: `:root { --a: #fff }\n.b:hover > a::after { content: "\\201C"; color: var(--a) }`,
  bash: `git commit -am "x" && echo $HOME | grep -v '^#' # done`,
  diff: `- old line\n+ new line\n context`,
  text: `plain  text\n\tonly`,
};

const edgeCases = {
  empty: '',
  'one blank line': '\n',
  'only blank lines': '\n\n\n',
  'only whitespace': '  \n\t\n \u00A0 ',
  'windows line endings': 'const a = 1;\r\n\r\nconst b = 2;\r\n',
  'astral characters': 'const 名 = "👩‍👩‍👧 𝒳";',
  markup: 'const html = "<b>&amp;</b>";',
};

const themeInputs = {
  single: 'github-dark',
  'italic, bold and underlined': 'dracula',
  'light and dark': { light: 'github-light', dark: 'github-dark' },
  'three, with font styles': {
    light: 'vitesse-light',
    dark: 'dracula',
    dim: 'night-owl',
  },
  'css variables': createCssVariablesTheme(),
} satisfies Record<string, Theme | Themes>;

const optionSets = {
  defaults: {},
  'whitespace kept apart': { mergeWhitespaces: false },
  'whitespace always split': { mergeWhitespaces: 'never' },
  'same styles merged': { mergeSameStyleTokens: true },
  'inline structure': { structure: 'inline' },
  'no default color': { defaultColor: false },
  'light-dark()': { defaultColor: 'light-dark()' },
  'dark by default, custom prefix': {
    defaultColor: 'dark',
    cssVariablePrefix: '--code-',
  },
  'no root style': { rootStyle: false },
  'own root style': {
    rootStyle: 'color: red; --x: 1; font-weight: bold',
  },
  'no tabindex': { tabindex: false },
  'own tabindex': { tabindex: -1 },
  meta: { meta: { 'data-file': 'a.ts', title: 'A', __raw: 'x', _b: 1 } },
  'replaced colors': {
    colorReplacements: { '#e1e4e8': 'var(--fg)', '#f97583': 'tomato' },
  },
  'long lines left plain': { tokenizeMaxLineLength: 20 },
  'line numbers': { showLineNumbers: true },
  'line numbers from 10, two highlighted': {
    showLineNumbers: true,
    startingLineNumber: 10,
    highlightLineNumbers: [11, 12, 900],
  },
  'highlighted lines only': { highlightLineNumbers: [1] },
} satisfies Record<string, HighlighterOptions>;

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
    actual: renderReact(highlighter, code, shikiOptions, options),
    fromHast: hastToReact(highlighter.codeToHast(code, shikiOptions)),
  };
};

const supports = (theme: string, options: HighlighterOptions) =>
  options.defaultColor === undefined ||
  theme === 'light and dark' ||
  theme === 'three, with font styles';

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
