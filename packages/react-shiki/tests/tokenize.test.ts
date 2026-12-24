import * as fc from 'fast-check';
import { createHighlighter, createJavaScriptRegexEngine } from 'shiki';
import type { HighlighterCore, ThemeRegistrationAny } from 'shiki';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { resolveTheme } from '../src/lib/theme';
import { buildShikiOptions } from '../src/lib/options';
import { createTokenizer } from '../src/lib/tokenize';
import type { HighlighterOptions, Theme, Themes } from '../src/lib/types';
import {
  edgeCases,
  optionSets,
  samples,
  supports,
  themeInputs,
} from './samples';

const languages = [...Object.keys(samples), 'vue', 'yaml', 'ansi'];

const multiline = {
  vue: `<template>\n  <p :class="{ a: b }">{{ c }}</p>\n</template>\n<script setup lang="ts">\nconst a = \`x\n\${1}\`\n</script>\n<style>\n.a { color: red }\n</style>`,
  yaml: `a: |\n  text\n  - more\nb:\n  - &x 1\n  - *x # note`,
  ansi: `\u001B[31mred\nstill red\u001B[0m\nplain`,
  tsx: `/**\n * Doc\n */\nconst a = \`one\n\${b.map((c) => \`\n  \${c}\`)}\n\`;\nconst d = <A b={/x\\/y/g}>\n  text {/* c */}\n</A>;`,
};

const lineOver500Characters = `const long = [${'1, '.repeat(200)}];\n`;

const fragments = [
  lineOver500Characters,
  ...[...Object.values(samples), ...Object.values(multiline)].flatMap(
    (code) => code.split(/(?<=\n)/u)
  ),
  ...Object.values(edgeCases),
  '/*',
  '*/',
  '`',
  '${',
  '}',
  '"""',
  ' ',
  '\r',
  '\n',
  '\r\n',
];

const document = fc
  .array(fc.constantFrom(...fragments), { minLength: 1, maxLength: 25 })
  .map((parts) => parts.join(''));

const settings = fc
  .tuple(
    fc.constantFrom(...Object.entries(themeInputs)),
    fc.constantFrom(...Object.values(optionSets))
  )
  .filter(([[name], options]) => supports(name, options))
  .map(([[, theme], options]) => ({ theme, options }));

let highlighters: Record<'javascript' | 'oniguruma', HighlighterCore>;

beforeAll(async () => {
  const bundle = {
    langs: languages,
    themes: Object.values(themeInputs).flatMap(
      (theme) => resolveTheme(theme).themesToLoad
    ),
  };

  highlighters = {
    javascript: await createHighlighter({
      ...bundle,
      engine: createJavaScriptRegexEngine(),
    }),
    oniguruma: await createHighlighter(bundle),
  };
});

const stream = (
  highlighter: HighlighterCore,
  language: string,
  theme: Theme | Themes,
  options: HighlighterOptions = {}
) => {
  const tokenize = createTokenizer();

  const shikiOptions = buildShikiOptions(
    language,
    resolveTheme(theme),
    options
  );

  return (code: string) => {
    const { grammarState, ...actual } = tokenize(
      highlighter,
      code,
      shikiOptions
    );

    const { grammarState: expectedState, ...expected } =
      highlighter.codeToTokens(code, shikiOptions);

    return {
      actual: { ...actual, scopes: grammarState?.getScopes() },
      expected: { ...expected, scopes: expectedState?.getScopes() },
    };
  };
};

const coloring = (
  scope: string,
  name?: string
): ThemeRegistrationAny => ({
  ...(name && { name }),
  type: 'dark',
  settings: [
    { settings: { background: '#000000', foreground: '#ffffff' } },
    { scope, settings: { foreground: '#ff0000' } },
  ],
});

const tokenizedLength = (language: string, updates: string[]) => {
  const { oniguruma } = highlighters;
  const codeToTokens = vi.spyOn(oniguruma, 'codeToTokens');
  const tokenize = createTokenizer();

  const options = buildShikiOptions(
    language,
    resolveTheme('github-dark'),
    {}
  );

  for (const update of updates) {
    tokenize(oniguruma, update, options);
  }

  const total = codeToTokens.mock.calls.reduce(
    (sum, [tokenized]) => sum + tokenized.length,
    0
  );

  codeToTokens.mockRestore();

  return total;
};

describe('every update matches highlighting the whole code at once', () => {
  it.each(['oniguruma', 'javascript'] as const)(
    'however the code is split, on the %s engine',
    async (engine) => {
      await fc.assert(
        fc.property(
          document,
          fc.constantFrom(...languages),
          settings,
          fc.array(fc.oneof(fc.nat(5), fc.nat(300)), { maxLength: 12 }),
          fc.constantFrom('', '\n'),
          (code, language, { theme, options }, chunks, ending) => {
            const update = stream(
              highlighters[engine],
              language,
              theme,
              options
            );

            let end = 0;

            for (const length of [...chunks, code.length]) {
              end += length;

              const { actual, expected } = update(
                code.slice(0, end) + ending
              );

              expect(actual).toStrictEqual(expected);
            }
          }
        ),
        { numRuns: 500 }
      );
    }
  );

  it.each(Object.entries({ ...samples, ...multiline }))(
    'one character at a time: %s',
    (language, code) => {
      for (const theme of Object.values(themeInputs)) {
        const update = stream(highlighters.oniguruma, language, theme);

        for (let end = 0; end <= code.length; end += 1) {
          const { actual, expected } = update(code.slice(0, end));

          expect(actual).toStrictEqual(expected);
        }
      }
    }
  );

  it('when code is edited, replaced or taken back instead of added', async () => {
    await fc.assert(
      fc.property(
        fc.array(document, { minLength: 2, maxLength: 4 }),
        fc.array(fc.tuple(fc.nat(), fc.nat()), { maxLength: 12 }),
        settings,
        (documents, steps, { theme, options }) => {
          const update = stream(
            highlighters.oniguruma,
            'tsx',
            theme,
            options
          );

          for (const [pick, cut] of steps) {
            const code = documents[pick % documents.length] ?? '';

            const { actual, expected } = update(
              code.slice(0, cut % (code.length + 1))
            );

            expect(actual).toStrictEqual(expected);
          }
        }
      ),
      { numRuns: 300 }
    );
  });

  it('when a starting grammar state or context is given', () => {
    const { oniguruma } = highlighters;
    const context = 'const a = `';

    const grammarState = oniguruma.getLastGrammarState(context, {
      lang: 'tsx',
      theme: 'github-dark',
    });

    for (const options of [
      { grammarContextCode: context },
      { grammarState },
    ]) {
      const update = stream(oniguruma, 'tsx', 'github-dark', options);

      for (const code of ['\n', '\nb', '\nb\nc', '\nb\nc`;\nlet d']) {
        const { actual, expected } = update(code);

        expect(actual).toStrictEqual(expected);
      }
    }
  });

  it('when an embedded language loads halfway', async () => {
    const highlighter = await createHighlighter({
      langs: ['markdown'],
      themes: ['github-dark'],
    });

    const update = stream(highlighter, 'markdown', 'github-dark');
    const code = '# Hi\n\n```ruby\nputs :hi\nputs :you\n```\n';

    update(code.slice(0, 20));
    update(code.slice(0, 26));
    await highlighter.loadLanguage('ruby');

    for (let end = 27; end <= code.length; end += 1) {
      const { actual, expected } = update(code.slice(0, end));

      expect(actual).toStrictEqual(expected);
    }
  });

  it('when a custom theme replaces a bundled one halfway', async () => {
    const highlighter = await createHighlighter({
      langs: ['tsx'],
      themes: ['nord', 'github-dark'],
    });

    const update = stream(highlighter, 'tsx', 'nord');

    update('a');
    update('a = `x\nb');
    await highlighter.loadTheme(coloring('string', 'nord'));

    const applyByUsingAnotherTheme = () =>
      highlighter.codeToTokens('', { lang: 'tsx', theme: 'github-dark' });

    applyByUsingAnotherTheme();

    for (const code of ['a = `x\nb`', 'a = `x\nb`\nc']) {
      const { actual, expected } = update(code);

      expect(actual).toStrictEqual(expected);
    }
  });

  it('when the highlighter comes from a Shiki without resolveLangAlias', async () => {
    const older = await createHighlighter({
      langs: ['tsx'],
      themes: ['github-dark'],
    });

    Reflect.deleteProperty(older, 'resolveLangAlias');

    const update = stream(older, 'tsx', 'github-dark');

    for (const code of ['a`', 'a`\nb', 'a`\nb\nc`\nd']) {
      const { actual, expected } = update(code);

      expect(actual).toStrictEqual(expected);
    }
  });

  it.each<[string, Theme | Themes]>([
    ['has no name', coloring('string')],
    [
      'shares its name with another',
      { light: coloring('string', 'a'), dark: coloring('comment', 'a') },
    ],
    ['is none', { light: 'none', dark: 'github-dark' }],
  ])('when a theme %s', (_, theme) => {
    const update = stream(highlighters.oniguruma, 'tsx', theme, {
      includeExplanation: true,
    });

    for (const code of ['a`', 'a`\nb', 'a`\nb\nc', 'a`\nb\nc`\nd']) {
      const { actual, expected } = update(code);

      expect(actual).toStrictEqual(expected);
    }
  });
});

describe('work per update', () => {
  const lines = Array.from(
    { length: 200 },
    (_, index) => `const line${index} = ${index};`
  );

  const code = lines.join('\n');

  const grow = (step: number, ending = '') =>
    Array.from(
      { length: Math.ceil(code.length / step) },
      (_, index) => code.slice(0, (index + 1) * step) + ending
    );

  it.each([
    ['plain updates', ''],
    ['updates that each end in a newline', '\n'],
  ])('tokenizes only unfinished lines with %s', (_, ending) => {
    const updates = grow(10, ending);

    expect(tokenizedLength('tsx', updates)).toBeLessThan(
      code.length + updates.length * 40
    );
  });

  it('tokenizes code that never grows once', () => {
    expect(tokenizedLength('tsx', [code])).toBe(code.length);
  });

  it('keeps the token arrays of finished lines', () => {
    const tokenize = createTokenizer();

    const options = buildShikiOptions(
      'text',
      resolveTheme('github-dark'),
      {}
    );

    const update = (text: string) =>
      tokenize(highlighters.oniguruma, text, options).tokens;

    update('a');
    const before = update('a\nb');
    const after = update('a\nbc\nd');

    expect(after[0]).toBe(before[0]);
    expect(after[1]).not.toBe(before[1]);
  });
});
