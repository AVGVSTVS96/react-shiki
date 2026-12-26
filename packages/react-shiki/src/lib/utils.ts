import * as React from 'react';
import { dequal } from 'dequal';

import type { TimeoutState } from './types';

/**
 * Returns a referentially stable version of `value` that only updates when content changes.
 * Uses reference equality as a fast path and deep comparison to prevent unnecessary updates.
 */
export const useStableValue = <T>(value: T): T => {
  const ref = React.useRef(value);

  const stable =
    value === ref.current || dequal(value, ref.current)
      ? ref.current
      : value;

  React.useEffect(() => {
    ref.current = stable;
  }, [stable]);

  return stable;
};

// oxlint-disable-next-line eslint/no-empty-function -- the value never changes, so there is nothing to subscribe to
const subscribeToNothing = () => () => {};

const useMounted = () => {
  const [mounted, setMounted] = React.useState(false);

  React.useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- mounting is the only signal React 16 and 17 give that hydration is over
    setMounted(true);
  }, []);

  return mounted;
};

/**
 * Returns `false` during SSR and hydration, and `true` on client renders.
 * Falls back to a mount effect on React 16/17, which lack `useSyncExternalStore`.
 */
export const useHydrated: () => boolean =
  'useSyncExternalStore' in React
    ? () =>
        React.useSyncExternalStore(
          subscribeToNothing,
          () => true,
          () => false
        )
    : useMounted;

/**
 * Optionally throttles rapid sequential highlighting operations
 *
 * @example
 * const timeoutControl = useRef<TimeoutState>({
 *   nextAllowedTime: 0,
 *   timeoutId: undefined
 * });
 *
 * throttleHighlighting(highlightCode, timeoutControl, 1000);
 */
export const throttleHighlighting = (
  performHighlight: () => Promise<void>,
  timeoutControl: { current: TimeoutState },
  throttleMs: number
) => {
  clearTimeout(timeoutControl.current.timeoutId);

  const delay = Math.max(
    0,
    timeoutControl.current.nextAllowedTime - Date.now()
  );

  timeoutControl.current.timeoutId = setTimeout(() => {
    void performHighlight();
    timeoutControl.current.nextAllowedTime = Date.now() + throttleMs;
  }, delay);
};
