import { StrictMode, Suspense, useState } from 'react';
import type { ReactNode } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import {
  act,
  cleanup,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';
import { createHighlighter } from 'shiki';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';
import { ShikiError } from 'shiki/core';
import type {
  Highlighter,
  LanguageRegistration,
  ShikiTransformer,
  ThemeRegistration,
} from 'shiki';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { ShikiHighlighter, useShikiHighlighter } from '../src/index';
import { useShikiHighlighter as useCoreHighlighter } from '../src/core';
import type {
  HighlightCache,
  HighlighterOptions,
  Language,
  Theme,
  Themes,
} from '../src/index';
import { outOfType } from './out-of-type';

interface CodeProps extends HighlighterOptions {
  code: string;
  language?: Language;
  theme?: Theme | Themes;
  onRender?: (output: ReactNode) => void;
}

const Bundled = ({
  code,
  language = 'javascript',
  theme = 'github-dark',
  onRender,
  ...options
}: CodeProps) => {
  const output = useShikiHighlighter(code, language, theme, options);
  onRender?.(output);

  return <div data-testid="code">{output}</div>;
};

const Core = ({
  code,
  language = 'javascript',
  theme = 'github-dark',
  onRender,
  ...options
}: CodeProps) => {
  const output = useCoreHighlighter(code, language, theme, options);
  onRender?.(output);

  return <div data-testid="code">{output}</div>;
};

let highlighter: Highlighter;
let nordHighlighter: Highlighter;

beforeAll(async () => {
  [highlighter, nordHighlighter] = await Promise.all([
    createHighlighter({
      langs: ['javascript', 'markdown'],
      themes: ['github-dark', 'github-light'],
    }),
    createHighlighter({
      langs: ['javascript'],
      themes: ['nord'],
    }),
  ]);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const shownCode = () => screen.getByTestId('code').textContent;

const shownTheme = () =>
  screen.getByTestId('code').querySelector('pre')?.className;

const recordOutputs = () => {
  const outputs: ReactNode[] = [];

  return {
    onRender: (output: ReactNode) => {
      outputs.push(output);
    },
    outputs,
  };
};

const flush = async () => {
  await act(async () => {});
};

const noop = () => {};

const deferred = <T,>() => {
  let settle: (value: T) => void = noop;

  // oxlint-disable-next-line promise/avoid-new -- manual promise resolution for out-of-order load tests
  const promise = new Promise<T>((resolve) => {
    settle = resolve;
  });

  return { promise, resolve: settle };
};

const pointGrammar = (name: string): LanguageRegistration => ({
  name,
  patterns: [{ match: String.raw`\b(move|draw)\b`, name: 'keyword' }],
  repository: {},
  scopeName: `source.${name}`,
});

const advance = async (ms: number) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};

const block = (
  code: string,
  cache: HighlightCache,
  theme = 'github-dark'
) => (
  <Core
    cache={cache}
    code={code}
    highlighter={highlighter}
    theme={theme}
  />
);

const describeDom = (root: Element) =>
  [...root.querySelectorAll<HTMLElement>('*')].map((element) => [
    element.tagName,
    element.className,
    element.tabIndex,
    element.style.cssText,
    element.textContent,
  ]);

const delayed = (code: string) => (
  <Core code={code} highlighter={highlighter} delay={100} />
);

const customTheme = (name: string, bg: string): ThemeRegistration => ({
  bg,
  fg: '#ffffff',
  name,
  settings: [],
  type: 'dark',
});

const Suspend = ({
  pending,
}: {
  pending: Promise<undefined>;
}): ReactNode => {
  // oxlint-disable-next-line typescript/only-throw-error -- React Suspense suspends by throwing a promise (React 18 and 19)
  throw pending;
};

const Inline = ({ label, delay }: { label: string; delay?: number }) => {
  const output = useCoreHighlighter(
    'let a',
    'javascript',
    'github-dark',
    {
      delay,
      highlighter,
      transformers: [{ preprocess: (code) => label + code }],
    }
  );

  return <div data-testid="code">{output}</div>;
};

const InlineEngine = () => {
  const result = useShikiHighlighter(
    'let a',
    'javascript',
    'github-dark',
    {
      delay: 100,
      engine: createJavaScriptRegexEngine(),
    }
  );

  return <div data-testid="code">{result}</div>;
};

const Decorated = ({
  label,
  cache,
  delay,
}: Pick<HighlighterOptions, 'cache' | 'delay'> & { label: string }) => {
  const output = useCoreHighlighter(
    'let a',
    'javascript',
    'github-dark',
    {
      highlighter,
      cache,
      delay,
      decorations: [
        {
          start: 0,
          end: 3,
          transform(element) {
            element.properties['data-label'] = label;
          },
        },
      ],
    }
  );

  return <div data-testid="code">{output}</div>;
};

describe('when the language and theme are loaded', () => {
  it('highlights on the first render, with nothing rendered before it', async () => {
    const { onRender, outputs } = recordOutputs();

    render(
      <Core
        code="let a = 1"
        highlighter={highlighter}
        onRender={onRender}
      />
    );
    await flush();

    expect(outputs).toHaveLength(1);
    expect(shownCode()).toBe('let a = 1');
    expect(shownTheme()).toBe('shiki github-dark');
  });

  it('highlights the first render of a later block with the bundled highlighter', async () => {
    render(<Bundled code="first" />);
    await screen.findByText('first');

    const { onRender, outputs } = recordOutputs();
    render(<Bundled code="second" onRender={onRender} />);
    await flush();

    expect(outputs).toHaveLength(1);
    expect(screen.getByText('second')).toBeInTheDocument();
  });

  it.each<[string, Partial<CodeProps>]>([
    ['an unknown language', { language: 'not-a-language' }],
    ['a custom grammar', { language: pointGrammar('object-point') }],
    [
      'an unknown embedded language',
      { code: '```not-a-language\n```', language: 'markdown' },
    ],
  ])('highlights a later block at once with %s', async (_, props) => {
    const { container } = render(<Bundled code="move 1" {...props} />);

    await waitFor(() => {
      expect(container.querySelector('pre')).not.toBeNull();
    });

    const { onRender, outputs } = recordOutputs();
    render(<Bundled code="move 1" {...props} onRender={onRender} />);

    expect(outputs).toHaveLength(1);
    expect(outputs).not.toContain(null);
  });

  it('shows new code in the same render that receives it', () => {
    const { onRender, outputs } = recordOutputs();
    const props = { highlighter, onRender };
    const { rerender } = render(<Core code="a" {...props} />);

    for (const code of ['ab', 'abc', 'x']) {
      rerender(<Core code={code} {...props} />);

      expect(shownCode()).toBe(code);
    }

    expect(outputs).toHaveLength(4);
  });

  it('highlights once per change, not once per render', () => {
    const tokenize = vi.spyOn(highlighter, 'codeToTokens');

    const element = (code: string) => (
      <Core
        code={code}
        highlighter={highlighter}
        highlightLineNumbers={[1]}
      />
    );

    const { rerender } = render(element('a'));
    rerender(element('a'));
    rerender(element('a'));

    expect(tokenize).toHaveBeenCalledOnce();

    rerender(element('b'));

    expect(tokenize).toHaveBeenCalledTimes(2);
  });

  it('applies inline transformers on the first warm render and reflects new closures', () => {
    const { rerender } = render(<Inline label="first " />);
    expect(shownCode()).toBe('first let a');
    rerender(<Inline label="second " />);
    expect(shownCode()).toBe('second let a');
  });

  it('works in StrictMode', () => {
    render(
      <StrictMode>
        <Core code="let a" highlighter={highlighter} />
      </StrictMode>
    );

    expect(shownCode()).toBe('let a');
  });

  it.each(['react', 'html', 'tokens'] as const)(
    'returns %s output on the first render',
    (outputFormat) => {
      const first: unknown[] = [];

      const Harness = () => {
        first.push(
          useCoreHighlighter('let a', 'javascript', 'github-dark', {
            highlighter,
            outputFormat,
          })
        );

        return null;
      };

      render(<Harness />);

      expect(first[0]).not.toBeNull();
    }
  );
});

describe('when something still has to load', () => {
  it('renders null first, then the highlighted code', async () => {
    const { onRender, outputs } = recordOutputs();

    render(
      <Bundled code="fn main() {}" language="rust" onRender={onRender} />
    );

    expect(outputs[0]).toBeNull();

    await screen.findByText('fn');

    expect(shownCode()).toBe('fn main() {}');
  });

  it('keeps the old code on screen until the new theme has loaded', async () => {
    const { onRender, outputs } = recordOutputs();
    const { rerender } = render(<Bundled code="let a" />);
    await screen.findByText('let');

    rerender(<Bundled code="let a" theme="nord" onRender={onRender} />);

    expect(shownTheme()).toBe('shiki github-dark');

    await waitFor(() => {
      expect(shownTheme()).toBe('shiki nord');
    });

    expect(outputs).not.toContain(null);
  });

  it('waits for the languages embedded in the code', async () => {
    const code = '```not-a-language\n```\n```ruby\nputs :hi\n```';
    render(<Bundled code="# Hi" language="markdown" />);
    await screen.findByText('# Hi');

    const { onRender, outputs } = recordOutputs();
    render(
      <Bundled code={code} language="markdown" onRender={onRender} />
    );

    expect(outputs[0]).toBeNull();

    const symbol = await screen.findByText(':hi');

    expect(symbol).toHaveStyle({ color: 'rgb(121, 184, 255)' });
  });

  it('waits for a grammar passed as a dynamic import, once', async () => {
    const grammar = deferred<{ default: LanguageRegistration }>();
    const preloadLanguages = [async () => await grammar.promise];
    const { onRender, outputs } = recordOutputs();

    const props = {
      code: 'move 10',
      language: 'dynamic-point',
      onRender,
      preloadLanguages,
    };

    render(<Bundled {...props} />);
    await flush();

    expect(shownCode()).toBe('');

    await act(async () => {
      grammar.resolve({ default: pointGrammar('dynamic-point') });
    });
    await screen.findByText('move');
    cleanup();
    render(<Bundled code="end" language="lua" />);
    await screen.findByText('end');
    cleanup();
    outputs.length = 0;

    render(<Bundled {...props} />);

    expect(outputs).toHaveLength(1);
    expect(screen.getByText('move')).toBeInTheDocument();
  });

  it.each(['getter', 'promise'])(
    'registers a new grammar when the %s changes without a source edit',
    async (kind) => {
      const name = `replace-${kind}`;
      const props = { code: 'move 10', language: name };
      const first = async () => pointGrammar(`first-${name}`);
      const second = async () => pointGrammar(name);

      const { rerender } = render(
        <Bundled
          {...props}
          preloadLanguages={kind === 'getter' ? first : first()}
        />
      );

      await screen.findByText('move 10');
      rerender(
        <Bundled
          {...props}
          preloadLanguages={kind === 'getter' ? second : second()}
        />
      );
      const move = await screen.findByText('move');

      expect(move).toHaveStyle({
        color: 'rgb(249, 117, 131)',
      });
    }
  );

  it('ignores a slow load that finishes after the one that replaced it', async () => {
    const first = deferred<{ default: LanguageRegistration }>();
    const second = deferred<{ default: LanguageRegistration }>();
    const loadFirst = [async () => await first.promise];
    const loadSecond = [async () => await second.promise];

    const { rerender } = render(
      <Bundled
        code="old"
        language="point-1"
        preloadLanguages={loadFirst}
      />
    );

    rerender(
      <Bundled
        code="new"
        language="point-2"
        preloadLanguages={loadSecond}
      />
    );

    await act(async () => {
      second.resolve({ default: pointGrammar('point-2') });
    });
    await screen.findByText('new');

    await act(async () => {
      first.resolve({ default: pointGrammar('point-1') });
    });
    await flush();

    expect(shownCode()).toBe('new');
  });

  it('accepts a new loader after a transformer throws', async () => {
    const report = vi.spyOn(console, 'error');
    const props = { language: 'point-after-error', code: 'move 10' };
    const error = new Error('invalid input');

    const { rerender } = render(
      <Bundled
        {...props}
        preloadLanguages={async () => pointGrammar('unrelated')}
        transformers={[
          {
            preprocess() {
              throw error;
            },
          },
        ]}
      />
    );

    await flush();
    expect(report).toHaveBeenCalledWith(
      '[react-shiki] highlight failed',
      error
    );

    rerender(
      <Bundled
        {...props}
        preloadLanguages={async () => pointGrammar(props.language)}
      />
    );
    await screen.findByText('move');
  });

  it('keeps the last highlight when the language becomes invalid', () => {
    const { rerender } = render(
      <Core code="let a" highlighter={highlighter} />
    );

    rerender(
      <Core
        code="let a"
        highlighter={highlighter}
        language={outOfType<Language>({ scopeName: 'source.invalid' })}
      />
    );

    expect(screen.getByText('let')).toHaveStyle({
      color: 'rgb(249, 117, 131)',
    });
  });

  it('reports a failure once and renders nothing', async () => {
    const report = vi.spyOn(console, 'error');

    render(
      <Bundled
        code="let a"
        highlighter={highlighter}
        theme="solarized-dark"
      />
    );
    await flush();

    expect(report).toHaveBeenCalledExactlyOnceWith(
      '[react-shiki] highlight failed',
      new ShikiError(
        'Theme `solarized-dark` not found, you may need to load it first'
      )
    );
    expect(shownCode()).toBe('');
  });

  it('never loads anything into a highlighter you pass in', async () => {
    const load = vi.spyOn(highlighter, 'loadLanguage');

    render(
      <Bundled
        code={'```python\nx = 1\n```'}
        highlighter={highlighter}
        language="markdown"
      />
    );
    await flush();

    expect(shownCode()).toContain('x = 1');
    expect(load).not.toHaveBeenCalled();
  });

  it('restores a bundled theme after a custom theme with the same name', async () => {
    const { rerender } = render(
      <Bundled code="let a" theme="github-dark" />
    );

    await screen.findByText('let');

    const bundledBg = screen.getByTestId('code').querySelector('pre')
      ?.style.backgroundColor;

    rerender(
      <Bundled
        code="let a"
        theme={customTheme('github-dark', '#abcdef')}
      />
    );

    await waitFor(() => {
      expect(
        screen.getByTestId('code').querySelector('pre')?.style
          .backgroundColor
      ).toBe('rgb(171, 205, 239)');
    });

    rerender(<Bundled code="let a" theme="github-dark" />);

    await waitFor(() => {
      expect(
        screen.getByTestId('code').querySelector('pre')?.style
          .backgroundColor
      ).toBe(bundledBg);
    });
  });

  it('does not mutate a supplied highlighter during a suspended render', () => {
    const pending = deferred<undefined>();

    const { unmount } = render(
      <Suspense fallback={<div>loading</div>}>
        <Core
          code="let a"
          highlighter={nordHighlighter}
          theme={customTheme('nord', '#000000')}
        />
        <Suspend pending={pending.promise} />
      </Suspense>
    );

    expect(screen.getByText('loading')).toBeInTheDocument();
    unmount();

    render(
      <Core code="let a" highlighter={nordHighlighter} theme="nord" />
    );

    expect(
      screen.getByTestId('code').querySelector('pre')?.style
        .backgroundColor
    ).toBe('rgb(46, 52, 64)');
  });

  it('runs a user transformer once when switching to an unloaded theme', async () => {
    let calls = 0;

    const counter: ShikiTransformer = {
      name: 'counter',
      preprocess(code) {
        calls += 1;

        return `${code} ${calls}`;
      },
    };

    const { rerender } = render(
      <Bundled
        code="first"
        theme="github-dark"
        transformers={[counter]}
      />
    );

    await waitFor(() => {
      expect(shownCode()).toBe('first 1');
    });

    rerender(
      <Bundled
        code="second"
        theme="vitesse-dark"
        transformers={[counter]}
      />
    );

    await waitFor(() => {
      expect(shownCode()).toBe('second 2');
    });
    expect(calls).toBe(2);
  });
});

describe('server rendering', () => {
  it.each(['react', 'html'] as const)(
    'preserves inline line breaks through %s hydration',
    async (outputFormat) => {
      const element = (
        <ShikiHighlighter
          language="javascript"
          theme="github-dark"
          highlighter={highlighter}
          structure="inline"
          outputFormat={outputFormat}
        >
          {'let a\r\n\r\nlet b'}
        </ShikiHighlighter>
      );

      const container = document.createElement('div');
      container.innerHTML = renderToString(element);
      expect(container.querySelectorAll('br')).toHaveLength(2);
      expect(container.querySelector('pre')).toBeNull();

      const errors: unknown[] = [];

      const root = await act(async () =>
        hydrateRoot(container, element, {
          onRecoverableError: (error) => {
            errors.push(error);
          },
        })
      );

      expect(errors).toStrictEqual([]);
      expect(container.querySelector('span[style]')).not.toBeNull();
      expect(container.querySelectorAll('br')).toHaveLength(2);
      act(() => {
        root.unmount();
      });
    }
  );

  it.each<['react' | 'html']>([['react'], ['html']])(
    'hydrates plain code with a populated %s cache',
    async (outputFormat) => {
      const cache = new Map();
      const code = '<script>alert(1)</script>\r\n\r\nlet b';

      const element = (
        <ShikiHighlighter
          language="javascript"
          theme="github-dark"
          highlighter={highlighter}
          cache={cache}
          outputFormat={outputFormat}
          showLineNumbers
          startingLineNumber={5}
          highlightLineNumbers={[7]}
        >
          {code}
        </ShikiHighlighter>
      );

      render(element).unmount();
      expect(cache.size).toBe(1);

      const container = document.createElement('div');
      container.innerHTML = renderToString(element);

      const content = container.querySelector('[data-slot="content"]');
      expect(Boolean(content)).toBe(outputFormat === 'html');
      expect(container.querySelector('pre')?.style.backgroundColor).toBe(
        ''
      );
      expect(container.querySelector('script')).toBeNull();
      expect(container.querySelector('code')?.textContent).toBe(
        code.replaceAll('\r', '')
      );
      expect(container.querySelectorAll('.rs-line-number')).toHaveLength(
        3
      );
      expect(
        container.querySelector('.rs-highlighted-line')?.textContent
      ).toBe('let b');
      expect(container.querySelector('.github-dark')).toBeNull();

      const mismatches: unknown[] = [];

      const root = await act(async () =>
        hydrateRoot(container, element, {
          onRecoverableError: (error) => {
            mismatches.push(error);
          },
        })
      );

      expect(mismatches).toStrictEqual([]);
      expect(container.querySelector('[data-slot="content"]')).toBe(
        content
      );
      expect(container.querySelector('.github-dark')).not.toBeNull();
      expect(container.querySelectorAll('.rs-line-number')).toHaveLength(
        3
      );

      act(() => {
        root.unmount();
      });
    }
  );

  it('hydrates without a mismatch, then highlights once', async () => {
    const tokenize = vi.spyOn(highlighter, 'codeToTokens');
    const element = <Core code="let a" highlighter={highlighter} />;
    const container = document.createElement('div');
    container.innerHTML = renderToString(element);
    document.body.append(container);
    const mismatches: unknown[] = [];

    expect(shownCode()).toBe('');

    const root = await act(async () =>
      hydrateRoot(container, element, {
        onRecoverableError: (error) => {
          mismatches.push(error);
        },
      })
    );

    expect(mismatches).toStrictEqual([]);
    expect(shownCode()).toBe('let a');
    expect(tokenize).toHaveBeenCalledOnce();

    act(() => {
      root.unmount();
    });
    container.remove();
  });
});

describe('delay', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('highlights the first code on the next tick and spaces out later changes', async () => {
    const { rerender } = render(delayed('a'));
    expect(shownCode()).toBe('');

    await advance(0);
    expect(shownCode()).toBe('a');

    await advance(40);
    rerender(delayed('ab'));
    await advance(40);
    rerender(delayed('abc'));
    await advance(19);
    expect(shownCode()).toBe('a');

    await advance(1);
    expect(shownCode()).toBe('abc');

    rerender(delayed('abcd'));
    await advance(99);
    expect(shownCode()).toBe('abc');

    await advance(1);
    expect(shownCode()).toBe('abcd');
  });

  it('cancels an initial delayed highlight when unmounted immediately', async () => {
    const tokenize = vi.spyOn(highlighter, 'codeToTokens');
    const { unmount } = render(delayed('a'));
    unmount();
    await advance(1000);

    expect(tokenize).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not highlight again when nothing changed', async () => {
    const tokenize = vi.spyOn(highlighter, 'codeToTokens');
    const { rerender } = render(delayed('a'));
    await advance(0);
    rerender(delayed('a'));
    await advance(1000);

    expect(tokenize).toHaveBeenCalledOnce();
  });

  it('spaces out inline transformer changes and applies the latest', async () => {
    const highlightCode = vi.spyOn(highlighter, 'codeToHast');
    const { rerender } = render(<Inline label="a " delay={100} />);
    await advance(0);
    expect(shownCode()).toBe('a let a');

    for (const label of ['b ', 'c ', 'd ']) {
      rerender(<Inline label={label} delay={100} />);
      // oxlint-disable-next-line no-await-in-loop -- each change has to land inside the same delay
      await advance(10);
    }

    expect(shownCode()).toBe('a let a');
    expect(highlightCode).toHaveBeenCalledOnce();

    await advance(100);
    expect(shownCode()).toBe('d let a');

    await advance(1000);
    expect(highlightCode).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps callback changes throttled after a transformer throws', async () => {
    const report = vi.spyOn(console, 'error');
    const error = new Error('invalid update');

    const update = (label: string) => (
      <Core
        code="let a"
        delay={100}
        highlighter={highlighter}
        transformers={[
          {
            preprocess(source) {
              if (!label) {
                throw error;
              }

              return label + source;
            },
          },
        ]}
      />
    );

    const { rerender } = render(update('first '));
    await advance(0);
    rerender(update(''));
    await advance(100);

    rerender(update(''));
    rerender(update('last '));
    expect(report).toHaveBeenCalledExactlyOnceWith(
      '[react-shiki] highlight failed',
      error
    );
    expect(shownCode()).toBe('first let a');

    await advance(100);
    expect(shownCode()).toBe('last let a');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('applies the latest inline decoration without restarting the timer', async () => {
    const { rerender } = render(<Decorated label="a" delay={100} />);
    await advance(0);
    expect(screen.getByText('let')).toHaveAttribute('data-label', 'a');

    rerender(<Decorated label="b" delay={100} />);
    await advance(50);
    rerender(<Decorated label="c" delay={100} />);
    expect(screen.getByText('let')).toHaveAttribute('data-label', 'a');
    await advance(50);
    expect(screen.getByText('let')).toHaveAttribute('data-label', 'c');
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([0, 100])(
    'settles after an inline grammar import with delay %i',
    async (delay) => {
      const next = deferred<LanguageRegistration>();
      const language = `inline-${delay}`;
      let loads = 0;

      const InlineGrammar = () => {
        const result = useShikiHighlighter(
          'move 10',
          language,
          'github-dark',
          {
            delay,
            preloadLanguages: [
              async () => {
                loads += 1;

                return loads === 1
                  ? pointGrammar(language)
                  : await next.promise;
              },
            ],
          }
        );

        return <div data-testid="code">{result}</div>;
      };

      render(<InlineGrammar />);
      await advance(0);
      await advance(100);
      expect(loads).toBe(1);
      expect(screen.getByText('move')).toHaveStyle({
        color: 'rgb(249, 117, 131)',
      });
      expect(vi.getTimerCount()).toBe(0);
    }
  );

  it('stops waiting if an inline loader has no matching grammar', async () => {
    const { result } = renderHook(() =>
      useShikiHighlighter('move 10', 'unknown-point', 'github-dark', {
        delay: 100,
        outputFormat: 'tokens',
        preloadLanguages: async () => pointGrammar('other-grammar'),
      })
    );

    await advance(0);
    await advance(100);
    expect(result.current?.tokens[0]?.[0]?.content).toBe('move 10');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('uses a replacement loader batched with the previous import', async () => {
    const first = deferred<LanguageRegistration>();
    const language = 'batched-point';
    const loadFirst = async () => await first.promise;
    const loadPoint = async () => pointGrammar(language);

    const { result } = renderHook(() => {
      const [replaced, setReplaced] = useState(false);

      const output = useShikiHighlighter(
        'move 10',
        language,
        'github-dark',
        {
          outputFormat: 'tokens',
          preloadLanguages: replaced ? loadPoint : loadFirst,
        }
      );

      return { output, setReplaced };
    });

    await advance(0);

    await act(async () => {
      first.resolve(pointGrammar('initial-point'));
      await vi.advanceTimersByTimeAsync(0);
      result.current.setReplaced(true);
    });

    await advance(0);
    expect(result.current.output?.tokens[0]?.[0]?.content).toBe('move');
  });

  it('settles when a hook creates an engine on every render', async () => {
    const warn = vi.spyOn(console, 'warn');
    render(<InlineEngine />);
    await advance(0);
    await advance(100);
    expect(shownCode()).toBe('let a');
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('once at module scope')
    );
    expect(vi.getTimerCount()).toBe(0);
  });

  it('drops a waiting highlight on unmount', async () => {
    const tokenize = vi.spyOn(highlighter, 'codeToTokens');
    const { rerender, unmount } = render(delayed('a'));
    await advance(0);
    rerender(delayed('ab'));
    unmount();
    await advance(1000);

    expect(tokenize).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not leak previous output across an outputFormat switch while throttled', async () => {
    const seen: unknown[] = [];

    const FormatSwitch = ({
      outputFormat,
    }: {
      outputFormat: 'react' | 'tokens';
    }) => {
      const result = useCoreHighlighter(
        'let a',
        'javascript',
        'github-dark',
        {
          delay: 100,
          highlighter,
          outputFormat,
        }
      );

      seen.push(result);

      return (
        <div data-testid="code">
          {result && 'tokens' in result ? 'tokens' : result}
        </div>
      );
    };

    const { rerender } = render(<FormatSwitch outputFormat="tokens" />);
    await advance(0);

    seen.length = 0;
    rerender(<FormatSwitch outputFormat="react" />);

    expect(seen).toStrictEqual([null]);
    expect(shownCode()).toBe('');

    await advance(100);
    expect(shownCode()).toBe('let a');
  });

  it('does not reset the throttle window on a cache hit', async () => {
    const cache: HighlightCache = new Map();
    const props = { cache, delay: 100, highlighter };
    render(block('cached', cache)).unmount();

    const { rerender } = render(<Core {...props} code="cached" />);
    expect(shownCode()).toBe('cached');

    rerender(
      <Core
        {...props}
        code="first"
        transformers={[{ preprocess: (code) => code.toUpperCase() }]}
      />
    );
    await advance(0);
    expect(shownCode()).toBe('FIRST');

    await advance(90);
    rerender(<Core {...props} code="cached" />);
    expect(shownCode()).toBe('cached');
    expect(vi.getTimerCount()).toBe(0);

    await advance(10);
    rerender(<Core {...props} code="last" />);
    await advance(0);
    expect(shownCode()).toBe('last');
  });
});

describe('cache', () => {
  it('reuses the output of an unmounted block', () => {
    const tokenize = vi.spyOn(highlighter, 'codeToTokens');
    const cache: HighlightCache = new Map();

    render(block('let a', cache)).unmount();
    render(block('let a', cache));

    expect(shownCode()).toBe('let a');
    expect(tokenize).toHaveBeenCalledOnce();
  });

  it('stores only what was shown at unmount, not streaming partials', () => {
    const cache = new Map();
    const { rerender, unmount } = render(block('le', cache));
    rerender(block('let a', cache));

    expect(cache.size).toBe(0);

    unmount();

    expect([...cache.keys()]).toStrictEqual([
      expect.stringMatching(/\nlet a$/u),
    ]);
  });

  it('stores only what was shown at unmount in StrictMode, not streaming partials', () => {
    const cache = new Map();

    const { rerender, unmount } = render(
      <StrictMode>{block('le', cache)}</StrictMode>
    );

    rerender(<StrictMode>{block('let a', cache)}</StrictMode>);

    expect(cache.size).toBe(0);

    unmount();

    expect([...cache.keys()]).toStrictEqual([
      expect.stringMatching(/\nlet a$/u),
    ]);
  });

  it('discards an interrupted stream before caching the next edit', () => {
    const cache = new Map();
    const pending = deferred<undefined>();
    const prefix = 'let a = 1;\n';
    const final = `${prefix}let b = 2;`;

    const update = (text: string, suspend = false) => (
      <Suspense fallback="waiting">
        {block(text, cache)}
        {suspend && <Suspend pending={pending.promise} />}
      </Suspense>
    );

    const { rerender, unmount } = render(update(''));
    rerender(update(prefix));
    rerender(update(`${prefix}/*\nstill inside a comment`, true));
    expect(screen.getByText('waiting')).toBeInTheDocument();

    rerender(update(final));
    const expected = document.createElement('div');
    expected.innerHTML = highlighter.codeToHtml(final, {
      lang: 'javascript',
      theme: 'github-dark',
    });
    expect(describeDom(screen.getByTestId('code'))).toStrictEqual(
      describeDom(expected)
    );
    expect(cache.size).toBe(0);
    unmount();
    expect([...cache.keys()]).toStrictEqual([
      expect.stringContaining(final),
    ]);
  });

  it('keeps supplied highlighters apart in a shared cache', async () => {
    const cache: HighlightCache = new Map();
    render(block('let a', cache)).unmount();

    const other = await createHighlighter({
      langs: ['javascript'],
      themes: [customTheme('github-dark', '#abcdef')],
    });

    render(<Core code="let a" cache={cache} highlighter={other} />);
    expect(screen.getByTestId('code').querySelector('pre')).toHaveStyle({
      backgroundColor: 'rgb(171, 205, 239)',
    });
    other.dispose();
  });

  it('does not share output from decoration callbacks', () => {
    const cache = new Map();
    render(<Decorated label="first" cache={cache} />).unmount();
    render(<Decorated label="second" cache={cache} />);
    expect(screen.getByText('let')).toHaveAttribute(
      'data-label',
      'second'
    );
    expect(cache.size).toBe(0);
  });

  it('distinguishes grammar states with the same scopes', () => {
    const cache = new Map();
    const tail = '```\n# Heading';

    const afterFence = (opening: string) => (
      <Core
        code={tail}
        language="markdown"
        highlighter={highlighter}
        cache={cache}
        grammarState={highlighter.getLastGrammarState(opening, {
          lang: 'markdown',
          theme: 'github-dark',
        })}
      />
    );

    const first = render(afterFence('```'));
    const outside = first.container.innerHTML;
    first.unmount();

    const second = render(afterFence('````'));
    expect(second.container.innerHTML).not.toBe(outside);
  });

  it('loads a newly supplied grammar after a plaintext fallback', async () => {
    const cache = new Map();

    const props = {
      cache,
      code: 'move 10',
      language: 'cached-point',
    };

    const first = render(<Bundled {...props} />);
    await screen.findByText('move 10');
    first.unmount();
    expect(cache.size).toBe(0);

    render(
      <Bundled
        {...props}
        preloadLanguages={pointGrammar(props.language)}
      />
    );
    const keyword = await screen.findByText('move');
    expect(keyword).toHaveStyle({
      color: 'rgb(249, 117, 131)',
    });
  });

  it('keeps themes apart', () => {
    const cache: HighlightCache = new Map();

    render(block('let a', cache)).unmount();
    render(block('let a', cache, 'github-light'));

    expect(shownTheme()).toBe('shiki github-light');
  });

  it('keeps output formats apart', () => {
    const cache: HighlightCache = new Map();
    render(block('let a', cache)).unmount();
    const outputs: unknown[] = [];

    const Html = () => {
      outputs.push(
        useCoreHighlighter('let a', 'javascript', 'github-dark', {
          cache,
          highlighter,
          outputFormat: 'html',
        })
      );

      return null;
    };

    render(<Html />);

    expect(outputs).toStrictEqual([
      highlighter.codeToHtml('let a', {
        lang: 'javascript',
        theme: 'github-dark',
      }),
    ]);
  });

  it('follows a theme change while mounted', () => {
    const cache: HighlightCache = new Map();
    render(block('let a', cache)).unmount();
    const { rerender } = render(block('let a', cache));
    rerender(block('let a', cache, 'github-light'));

    expect(shownTheme()).toBe('shiki github-light');
  });

  it('stores nothing for a block unmounted before it loaded', () => {
    const cache = new Map();
    render(<Bundled cache={cache} code="x" language="perl" />).unmount();

    expect(cache.size).toBe(0);
  });

  it('reuses cached code when a mounted block switches back to it', () => {
    const tokenize = vi.spyOn(highlighter, 'codeToTokens');
    const cache: HighlightCache = new Map();

    render(block('let a', cache)).unmount();
    const { rerender } = render(block('let b', cache));
    rerender(block('let a', cache));

    expect(shownCode()).toBe('let a');
    expect(tokenize).toHaveBeenCalledTimes(2);
  });
});

describe('markup', () => {
  it('renders the same DOM as Shiki’s own HTML', () => {
    const code = 'const a = /b+/g; // sum\n\n  return a;\n';
    const theme = { light: 'github-light', dark: 'github-dark' };

    render(<Core code={code} highlighter={highlighter} theme={theme} />);

    const expected = document.createElement('div');
    expected.innerHTML = highlighter.codeToHtml(code, {
      lang: 'javascript',
      themes: theme,
    });

    expect(describeDom(screen.getByTestId('code'))).toStrictEqual(
      describeDom(expected)
    );
  });
});
