import { describe, expect, it, vi } from 'vitest';
import { act, render, waitFor } from '@testing-library/react';
import { ShikiHighlighter as Web } from '../src/web';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';
import { useShikiHighlighter, ShikiHighlighter } from '../src/index';

const HookHarness = () => {
  const out = useShikiHighlighter(
    'const a = 1;',
    'javascript',
    'github-dark',
    { engine: 'javascript' }
  );

  return <div data-testid="out">{out}</div>;
};

describe('JavaScript engine', () => {
  it('highlights via the hook', async () => {
    const { getByTestId } = render(<HookHarness />);
    await waitFor(() => {
      expect(getByTestId('out').textContent).toContain('const a = 1;');
      expect(getByTestId('out').querySelector('pre')).not.toBeNull();
    });
  });

  it('is referentially stable when passed inline: renders settle', async () => {
    const rendered = vi.fn<() => void>();

    const Harness = () => {
      rendered();

      const out = useShikiHighlighter(
        'const b = 2;',
        'javascript',
        'github-dark',
        { engine: 'javascript' }
      );

      return <div data-testid="out">{out}</div>;
    };

    const { getByTestId } = render(<Harness />);
    await waitFor(() => {
      expect(getByTestId('out').textContent).toContain('const b = 2;');
    });
    const settled = rendered.mock.calls.length;

    await act(async () => {});
    expect(rendered).toHaveBeenCalledTimes(settled);
  });

  it('works as a component prop', async () => {
    const { container } = render(
      <ShikiHighlighter
        language="javascript"
        theme="github-dark"
        engine="javascript"
      >
        const c = 3;
      </ShikiHighlighter>
    );

    await waitFor(() => {
      expect(container.textContent).toContain('const c = 3;');
      expect(container.querySelector('pre.github-dark')).not.toBeNull();
    });
  });
});

describe('shared bundle engine', () => {
  it('warns once for conflicting requests even on a cache hit', async () => {
    const warn = vi.spyOn(console, 'warn');
    const cache = new Map();
    const props = { cache, language: 'tsx', theme: 'github-dark' };
    const code = 'const value = 1';

    const first = render(
      <ShikiHighlighter {...props}>{code}</ShikiHighlighter>
    );

    await first.findByText('const');
    first.unmount();

    vi.stubEnv('NODE_ENV', 'production');

    try {
      const production = render(
        <ShikiHighlighter {...props} engine="oniguruma">
          {code}
        </ShikiHighlighter>
      );

      expect(production.getByText('const')).toBeInTheDocument();
      expect(warn).not.toHaveBeenCalled();
      production.unmount();
    } finally {
      vi.unstubAllEnvs();
    }

    const next = render(
      <ShikiHighlighter {...props} engine="oniguruma">
        {code}
      </ShikiHighlighter>
    );

    expect(next.getByText('const')).toBeInTheDocument();
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('first engine')
    );
    next.rerender(
      <ShikiHighlighter {...props} engine="oniguruma">
        let x
      </ShikiHighlighter>
    );
    expect(warn).toHaveBeenCalledOnce();
    next.unmount();
    warn.mockRestore();
  });

  it('keeps the web bundle independent and ignores unused custom engines', async () => {
    const warn = vi.spyOn(console, 'warn');
    const engine = createJavaScriptRegexEngine();
    const scan = vi.spyOn(engine, 'createScanner');
    const props = { language: 'tsx', theme: 'github-dark' };

    const view = render(
      <Web {...props} engine="oniguruma">
        let a
      </Web>
    );

    await view.findByText('let');
    view.rerender(<Web {...props}>let b</Web>);
    expect(warn).not.toHaveBeenCalled();
    view.rerender(
      <Web {...props} language="python" engine={engine}>
        def f(): pass
      </Web>
    );
    await view.findByText('def');
    expect(scan).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('first engine')
    );
    view.unmount();
    vi.restoreAllMocks();
  });
});
