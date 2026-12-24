import { useRef } from 'react';
import { renderHook } from '@testing-library/react';
import { vi, describe, expect, it } from 'vitest';
import { throttleHighlighting, useStableValue } from '../src/lib/utils';
import type { TimeoutState } from '../src/lib/types';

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

describe(throttleHighlighting, () => {
  it('bases next allowed time on execution time, not scheduling time', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-06T00:00:00.000Z'));

    const performHighlight = vi.fn<() => Promise<void>>();

    const { result } = renderHook(() =>
      useRef<TimeoutState>({
        nextAllowedTime: Date.now() + 100,
        timeoutId: undefined,
      })
    );

    throttleHighlighting(performHighlight, result.current, 250);

    vi.setSystemTime(new Date('2026-03-06T00:00:00.100Z'));
    await vi.runOnlyPendingTimersAsync();

    expect(performHighlight).toHaveBeenCalledOnce();
    expect(result.current.current.nextAllowedTime).toBe(Date.now() + 250);

    vi.useRealTimers();
  });
});
