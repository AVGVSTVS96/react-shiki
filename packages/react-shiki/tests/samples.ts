import { createCssVariablesTheme } from 'shiki';
import type { HighlighterOptions, Theme, Themes } from '../src/lib/types';

export const samples = {
  tsx: `/** Adds. */\nexport const add = <T,>(a: T, b?: number) => {\n\n\treturn <p className="x">{\`\${a} – \${b}\`}</p>;  \n};\n`,
  python: `@dataclass\nclass A:\n    """Doc\n    string"""\n    async def f(self, x: int = 1) -> str:\n        return f"{x!r:>10}"  # note`,
  markdown: `# Title\n\n**bold** _it_ ~~gone~~ [link](https://shiki.style)\n\n\`\`\`tsx\nconst a = 1;\n\`\`\`\n`,
  css: `:root { --a: #fff }\n.b:hover > a::after { content: "\\201C"; color: var(--a) }`,
  bash: `git commit -am "x" && echo $HOME | grep -v '^#' # done`,
  diff: `- old line\n+ new line\n context`,
  text: `plain  text\n\tonly`,
};

export const edgeCases = {
  empty: '',
  'one blank line': '\n',
  'only blank lines': '\n\n\n',
  'only whitespace': '  \n\t\n \u00A0 ',
  'windows line endings': 'const a = 1;\r\n\r\nconst b = 2;\r\n',
  'astral characters': 'const 名 = "👩‍👩‍👧 𝒳";',
  markup: 'const html = "<b>&amp;</b>";',
};

export const themeInputs = {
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

export const optionSets = {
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

export const supports = (theme: string, options: HighlighterOptions) =>
  options.defaultColor === undefined ||
  theme === 'light and dark' ||
  theme === 'three, with font styles';
