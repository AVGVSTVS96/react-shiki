import { isPlainLang } from 'shiki/core';
import type {
  CodeToHastOptions,
  GrammarState,
  HighlighterCore,
  ThemedToken,
  TokensResult,
} from 'shiki';

interface FinishedLines {
  code: string;
  tokens: ThemedToken[][];
  /** Grammar state after the last finished line */
  state?: GrammarState;
}

/**
 * Tokenizes `code`. While it grows, keeps the tokens of finished lines, by
 * reference, and tokenizes only from the last line with content.
 */
export type Tokenizer = (
  highlighter: HighlighterCore,
  code: string,
  options: CodeToHastOptions
) => TokensResult;

/**
 * The loaded grammar and themes that finished lines depend on, or `null` if
 * Shiki can't resume: ANSI has no grammar state, and state is looked up by
 * theme name, so every theme needs a loaded, unique one.
 */
const findDependencies = (
  highlighter: HighlighterCore,
  options: CodeToHastOptions
): unknown[] | null => {
  // Highlighters passed in by the user can come from an older Shiki.
  if (!('resolveLangAlias' in highlighter)) {
    return null;
  }

  const lang = highlighter.resolveLangAlias(options.lang);

  if (isPlainLang(lang)) {
    return [lang];
  }

  const themes = [
    ...new Set(
      'themes' in options
        ? Object.values(options.themes)
        : [options.theme]
    ),
  ];

  const names = new Set(
    themes.map((theme) =>
      typeof theme === 'string' ? theme : theme?.name
    )
  );

  const loadedThemes = highlighter.getLoadedThemes();

  const canResume =
    lang !== 'ansi' &&
    names.size === themes.length &&
    [...names].every((name) => loadedThemes.includes(name ?? ''));

  return canResume
    ? [
        highlighter.getLanguage(lang),
        ...themes.map((theme) =>
          typeof theme === 'string' ? highlighter.getTheme(theme) : theme
        ),
      ]
    : null;
};

/**
 * Highlighting is resumed at line boundaries because TextMate grammars never
 * look past the current line: a finished line can't change when code is added
 * after it.
 */
export const createTokenizer = (): Tokenizer => {
  let dependencies: unknown[] | null = null;
  let finished: FinishedLines | undefined;

  let last: { code: string; result: TokensResult } | undefined;

  const tokenize: Tokenizer = (highlighter, code, options) => {
    const previous = dependencies;
    dependencies = findDependencies(highlighter, options);

    // Loading an embedded language replaces the grammar that contains it, and
    // a custom theme can replace a bundled one of the same name. Both
    // invalidate the finished lines.
    const canResume =
      dependencies?.every((item, index) => item === previous?.[index]) &&
      code.startsWith(finished?.code ?? '');

    if (canResume && last?.code === code) {
      return last.result;
    }

    // Code that never grows is tokenized in one go, at no extra cost.
    if (!finished || !canResume) {
      finished = { code: '', tokens: [] };

      return highlighter.codeToTokens(code, options);
    }

    const tokenizeFrom = (
      { code: before, state }: FinishedLines,
      added: string
    ) => {
      const result = highlighter.codeToTokens(added, {
        ...options,
        grammarState: state ?? options.grammarState,
      });

      for (const token of result.tokens.flat()) {
        token.offset += before.length;
      }

      return result;
    };

    // Trailing blank lines stay unfinished: Markdown renderers end partial
    // code with a newline that is gone again in the next update.
    const added = code.slice(finished.code.length);

    const newlyFinished = added.slice(
      0,
      added.trimEnd().lastIndexOf('\n') + 1
    );

    if (newlyFinished) {
      const { tokens, grammarState } = tokenizeFrom(
        finished,
        newlyFinished
      );

      finished = {
        code: finished.code + newlyFinished,
        tokens: [...finished.tokens, ...tokens.slice(0, -1)],
        state: grammarState,
      };
    }

    const rest = tokenizeFrom(finished, code.slice(finished.code.length));

    // Shiki keys getLastGrammarState by the original token array, so finished
    // lines are prepended in place. Spreading them into `unshift` would
    // overflow the stack on very long code.
    const { tokens } = rest;
    const count = finished.tokens.length;
    tokens.length += count;
    tokens.copyWithin(count, 0, tokens.length - count);

    for (const [index, line] of finished.tokens.entries()) {
      tokens[index] = line;
    }

    return rest;
  };

  return (highlighter, code, options) => {
    const result = tokenize(highlighter, code, options);
    last = { code, result };

    return result;
  };
};
