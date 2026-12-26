import { StrictMode, startTransition, useState } from 'react';
import type { ReactNode } from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { createHighlighter } from 'shiki';
import type { Highlighter, TokensResult } from 'shiki';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  ShikiHighlighter as CoreBlock,
  useShikiHighlighter,
} from '../src/core';
import { ShikiHighlighter as FullBlock } from '../src/index';
import { ShikiHighlighter as WebBlock } from '../src/web';
import type { HighlighterOptions } from '../src/index';

const code = `/**
 * Adds
 */
export const add = (a: number, b = \`
  \${1}
\`) => {
  return a + b; // sum
};
`;

const themes = { light: 'github-light', dark: 'github-dark' };

const updates = (step: number) =>
  Array.from({ length: Math.ceil(code.length / step) }, (_, index) =>
    code.slice(0, (index + 1) * step)
  );

let highlighter: Highlighter;

beforeAll(async () => {
  highlighter = await createHighlighter({
    langs: ['tsx'],
    themes: Object.values(themes),
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const block = (text: string, options: HighlighterOptions = {}) => (
  <CoreBlock
    language="tsx"
    theme={themes}
    highlighter={highlighter}
    {...options}
  >
    {text}
  </CoreBlock>
);

const lines = () => [...document.querySelectorAll('.line')];

const markup = () => screen.getByTestId('shiki-container').innerHTML;

const markupAtOnce = (element: ReactNode) => {
  const { container, unmount } = render(element);
  expect(container.querySelector('pre.github-dark')).toBeInTheDocument();
  const html = container.firstElementChild?.innerHTML;
  unmount();

  return html;
};

const matchesFinalBlock = () => {
  const actual = screen.getByTestId('shiki-container');
  expect(actual.querySelector('pre.github-dark')).toBeInTheDocument();
  const expected = render(block(code));

  return actual.isEqualNode(expected.container.firstElementChild);
};

const countLines: HighlighterOptions = {
  transformers: [
    {
      name: 'count',
      pre(node) {
        node.properties['data-lines'] = this.lines.length;
      },
    },
  ],
};

describe('growing code', () => {
  it.each<[string, HighlighterOptions]>([
    ['by default', {}],
    [
      'with numbered and highlighted lines',
      {
        highlightLineNumbers: [11, 13],
        showLineNumbers: true,
        startingLineNumber: 10,
      },
    ],
    ['with a transformer', countLines],
    ['as HTML', { outputFormat: 'html' }],
  ])('has the DOM of a block highlighted at once, %s', (_, options) => {
    const expected = updates(7).map((text) =>
      markupAtOnce(block(text, options))
    );

    const { rerender } = render(block('', options));

    const actual = updates(7).map((text) => {
      rerender(block(text, options));

      return markup();
    });

    expect(actual).toStrictEqual(expected);
  });

  it('runs transformers on the updated code', () => {
    const { container, rerender } = render(block('let a', countLines));
    expect(container.querySelector('pre')).toHaveAttribute(
      'data-lines',
      '1'
    );

    rerender(block('let a\nlet b', countLines));
    expect(container.querySelector('pre')).toHaveAttribute(
      'data-lines',
      '2'
    );
  });

  it.each([
    ['full', FullBlock],
    ['web', WebBlock],
  ])('streams from the %s bundle', async (_, Block) => {
    const options = { language: 'tsx', theme: themes };
    const { rerender } = render(<Block {...options}>{'/**'}</Block>);

    await waitFor(() => {
      expect(
        document.querySelector('pre.github-dark .line')
      ).toHaveTextContent('/**');
    });

    for (const text of updates(7)) {
      rerender(<Block {...options}>{text}</Block>);
    }

    expect(matchesFinalBlock()).toBe(true);
  });

  it('reuses tokens when block attributes or line styles change', () => {
    const tokenize = vi.spyOn(highlighter, 'codeToTokens');
    const { container, rerender } = render(block(code));
    rerender(
      block(code, {
        meta: { 'data-file': 'example.tsx' },
        rootStyle: 'color:blue',
        tabindex: false,
        showLineNumbers: true,
        startingLineNumber: 5,
        highlightLineNumbers: [5],
      })
    );

    const pre = container.querySelector('pre');
    expect(pre).toHaveAttribute('data-file', 'example.tsx');
    expect(pre).toHaveStyle({ color: 'rgb(0, 0, 255)' });
    expect(pre).not.toHaveAttribute('tabindex');
    expect(lines()[0]).toHaveClass(
      'rs-line-number',
      'rs-highlighted-line'
    );
    expect(tokenize).toHaveBeenCalledOnce();
  });

  it('leaves the DOM of finished lines alone', async () => {
    const { rerender } = render(block(''));
    rerender(block(code.slice(0, 40)));
    const finished = lines().slice(0, 3);
    const changed = new Set<Node>();

    const observer = new MutationObserver((records) => {
      for (const { target } of records) {
        changed.add(target);
      }
    });

    observer.observe(document.body, {
      attributes: true,
      characterData: true,
      childList: true,
      subtree: true,
    });

    for (const text of updates(1).slice(40)) {
      rerender(block(text));
    }

    await act(async () => {});
    observer.disconnect();

    for (const [index, line] of finished.entries()) {
      expect(lines()[index]).toBe(line);
      expect([...changed].some((node) => line.contains(node))).toBe(
        false
      );
    }

    expect(changed.size).toBeGreaterThan(0);
  });

  it('keeps the token arrays of finished lines, for custom rendering', () => {
    const outputs: (TokensResult | null)[] = [];

    const Tokens = ({ text }: { text: string }) => {
      outputs.push(
        useShikiHighlighter(text, 'tsx', themes, {
          highlighter,
          outputFormat: 'tokens',
        })
      );

      return null;
    };

    const { rerender } = render(<Tokens text="a" />);
    rerender(<Tokens text={'a\nb'} />);
    rerender(<Tokens text={'a\nbc\nd'} />);

    const [, before, after] = outputs;

    expect(after?.grammarState).toBeDefined();
    expect(after && highlighter.getLastGrammarState(after.tokens)).toBe(
      after?.grammarState
    );
    expect(after?.tokens[0]).toBe(before?.tokens[0]);

    expect(after?.tokens).toStrictEqual(
      highlighter.codeToTokens('a\nbc\nd', { lang: 'tsx', themes }).tokens
    );
  });

  it('works in StrictMode', () => {
    const { rerender } = render(<StrictMode>{block('')}</StrictMode>);

    for (const text of updates(5)) {
      rerender(<StrictMode>{block(text)}</StrictMode>);
    }

    expect(matchesFinalBlock()).toBe(true);
  });
});

describe('when growing code changes course', () => {
  it('applies a theme or option change to finished lines', () => {
    const { rerender } = render(block(''));
    rerender(block(code.slice(0, 60)));
    rerender(block(code.slice(0, 90), { showLineNumbers: true }));

    expect(markup()).toBe(
      markupAtOnce(block(code.slice(0, 90), { showLineNumbers: true }))
    );
  });

  it('follows edits, resets and new code', () => {
    const { rerender } = render(block(''));

    for (const text of [
      code,
      code.replace('Adds', 'Sums'),
      `${code.replace('Adds', 'Sums')}// end`,
      '',
      'let a = `\n1',
      'let a = `\n1`',
      code,
    ]) {
      rerender(block(text));
      expect(markup()).toBe(markupAtOnce(block(text)));
    }
  });

  it('shows the right code when updates jump ahead and back', () => {
    const texts = updates(3);
    const seen: string[] = [];

    const Chat = () => {
      const [text, setText] = useState('');
      seen.push(text);

      return (
        <>
          {block(text)}
          {texts.map((next, index) => (
            <button
              key={next}
              type="button"
              onClick={() => {
                setText(next);

                startTransition(() => {
                  setText(texts[index + 4] ?? code);
                });
              }}
            >
              next
            </button>
          ))}
        </>
      );
    };

    render(<Chat />);

    for (const button of screen.getAllByRole('button')) {
      fireEvent.click(button);
    }

    expect(
      seen.some(
        (text, index) => text.length < (seen[index - 1] ?? '').length
      )
    ).toBe(true);
    expect(matchesFinalBlock()).toBe(true);
  });
});

describe('growing code with delay', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('ends on the highlighted final code', async () => {
    const { rerender } = render(block('', { delay: 50 }));

    for (const text of updates(5)) {
      rerender(block(text, { delay: 50 }));

      // oxlint-disable-next-line eslint/no-await-in-loop -- updates arrive one after another
      await act(async () => {
        await vi.advanceTimersByTimeAsync(20);
      });
    }

    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });

    expect(matchesFinalBlock()).toBe(true);
  });
});
