import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useStableValue } from '../src/lib/utils';

describe(useStableValue, () => {
  it('preserves reference for deep-equal objects across rerenders', () => {
    const { result, rerender } = renderHook(
      ({ val }) => useStableValue(val),
      { initialProps: { val: { theme: 'dark', nested: [1, 2] } } }
    );

    const first = result.current;
    rerender({ val: { theme: 'dark', nested: [1, 2] } });
    rerender({ val: { theme: 'dark', nested: [1, 2] } });
    expect(result.current).toBe(first);
  });

  it('updates reference when content actually changes', () => {
    const { result, rerender } = renderHook(
      ({ val }) => useStableValue(val),
      { initialProps: { val: { theme: 'dark' } } }
    );

    const first = result.current;
    rerender({ val: { theme: 'light' } });
    expect(result.current).not.toBe(first);
    expect(result.current).toEqual({ theme: 'light' });
  });
});
