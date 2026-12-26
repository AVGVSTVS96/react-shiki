import * as React from 'react';
import { dequal } from 'dequal';

/**
 * Returns a referentially stable version of `value` that only updates when content changes.
 * Uses reference equality as a fast path and deep comparison to prevent unnecessary updates.
 */
export const useStableValue = <T>(
  value: T,
  equal: (a: T, b: T) => boolean = dequal
): T => {
  const ref = React.useRef(value);

  const stable =
    value === ref.current || equal(value, ref.current)
      ? ref.current
      : value;

  React.useEffect(() => {
    ref.current = stable;
  }, [stable]);

  return stable;
};

// oxlint-disable-next-line eslint/no-empty-function -- the value never changes, so there is nothing to subscribe to
const subscribeToNothing = () => () => {};

/** Client rendering can highlight immediately after hydration. */
export const useHydrated = () =>
  React.useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false
  );
