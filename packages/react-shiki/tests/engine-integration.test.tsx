import { describe, expect, it, vi } from 'vitest';
import { act, render, waitFor } from '@testing-library/react';
import { createFullHighlighter } from '../src/bundles/full';
import { createWebHighlighter } from '../src/bundles/web';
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

describe('engine selection', () => {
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
      expect(container.querySelector('pre')).not.toBeNull();
    });
  });
});

describe('mixed engines', () => {
  it.each([
    {
      name: 'full',
      Block: ShikiHighlighter,
      select: createFullHighlighter,
      reverse: false,
    },
    {
      name: 'web',
      Block: Web,
      select: createWebHighlighter,
      reverse: true,
    },
  ])(
    'keeps the $name bundle cache and warm renders separate',
    async ({ Block, select, reverse }) => {
      const first = reverse ? 'oniguruma' : 'javascript';
      const second = reverse ? 'javascript' : 'oniguruma';
      const cache = new Map();
      const props = { cache, theme: 'github-dark', language: 'tsx' };
      const code = 'const n = 1';

      const one = render(
        <Block {...props} engine={first}>
          {code}
        </Block>
      );

      await one.findByText('const');
      one.unmount();

      const two = render(
        <Block {...props} engine={second}>
          {code}
        </Block>
      );

      await two.findByText('const');
      two.unmount();
      expect(cache.size).toBe(2);

      const a = await select(first)([], []);
      const b = await select(second)([], []);
      expect(a).not.toBe(b);
      expect(select()).toBe(select('javascript'));

      const highlightA = vi.spyOn(a, 'codeToTokens');
      const highlightB = vi.spyOn(b, 'codeToTokens');

      const warm = render(
        <Block {...props} engine={first}>
          let x
        </Block>
      );

      expect(highlightA).toHaveBeenCalledOnce();

      warm.rerender(
        <Block {...props} engine={second}>
          let x
        </Block>
      );
      expect(highlightB).toHaveBeenCalledOnce();
      warm.unmount();
      vi.restoreAllMocks();
    }
  );

  it('switches between custom engine promises on a mounted block', async () => {
    const a = createJavaScriptRegexEngine();
    const b = createJavaScriptRegexEngine();
    const first = Promise.resolve(a);
    const second = Promise.resolve(b);
    const scanA = vi.spyOn(a, 'createScanner');
    const scanB = vi.spyOn(b, 'createScanner');
    const props = { language: 'javascript', theme: 'github-dark' };

    const view = render(
      <ShikiHighlighter {...props} engine={first}>
        let a
      </ShikiHighlighter>
    );

    await view.findByText('let');
    expect(scanA.mock.calls.length).toBeGreaterThan(0);

    view.rerender(
      <ShikiHighlighter {...props} engine={second}>
        const b = 2
      </ShikiHighlighter>
    );
    await view.findByText('const');
    expect(scanB.mock.calls.length).toBeGreaterThan(0);
    view.unmount();
    vi.restoreAllMocks();
  });
});
