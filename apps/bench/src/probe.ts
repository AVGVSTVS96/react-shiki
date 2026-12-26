import { median } from './stats';

export interface Sample {
  totalMs: number;
  updateToPaintMs: number;
  worstUpdateToPaintMs: number;
  staleFrames: number;
  layoutShift: number;
  longestFreezeMs: number;
  commits: number;
  markup: string;
}

declare global {
  interface Window {
    reactCommits?: number;
    prepare: (journey: string) => Promise<void>;
    measure: (journey: string) => Promise<Sample>;
  }

  interface PerformanceEntry {
    value?: number;
  }
}

const heartbeatMs = 4;
const journeyTimeoutMs = 30_000;

const startHeartbeat = () => {
  let longest = 0;
  let last = performance.now();

  const beat = () => {
    const now = performance.now();
    longest = Math.max(longest, now - last - heartbeatMs);
    last = now;
  };

  const timer = setInterval(beat, heartbeatMs);

  return () => {
    beat();
    clearInterval(timer);

    return longest;
  };
};

const nextFrame = async () => {
  await new Promise<void>((resolve) => {
    requestAnimationFrame(() => {
      resolve();
    });
  });
};

const afterPaint = async () => {
  await new Promise<void>((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.addEventListener('message', () => {
      resolve();
    });
    port1.start();
    port2.postMessage(null);
  });
};

type TrackUpdate = (isHighlighted: () => boolean) => void;

export const measureJourney = async (
  act: (trackUpdate: TrackUpdate) => Promise<void> | void
): Promise<Sample> => {
  const entries: PerformanceEntry[] = [];

  const observer = new PerformanceObserver((list) => {
    entries.push(...list.getEntries());
  });

  observer.observe({ type: 'layout-shift' });

  const commits = window.reactCommits ?? 0;
  const updateToPaint: number[] = [];
  let pending: { at: number; isHighlighted: () => boolean }[] = [];
  let staleFrames = 0;
  let acting = true;
  const stopHeartbeat = startHeartbeat();
  const start = performance.now();

  const performAct = async () => {
    await act((isHighlighted) => {
      pending.push({ at: performance.now(), isHighlighted });
    });
    acting = false;
  };

  const acted = performAct();

  for (;;) {
    await nextFrame();

    const visible = pending.filter(({ isHighlighted }) =>
      isHighlighted()
    );

    pending = pending.filter((update) => !visible.includes(update));
    staleFrames += pending.length > 0 ? 1 : 0;
    await afterPaint();

    const paintedAt = performance.now();
    updateToPaint.push(...visible.map(({ at }) => paintedAt - at));

    if (!acting && pending.length === 0) {
      break;
    }

    if (performance.now() - start > journeyTimeoutMs) {
      stopHeartbeat();
      observer.disconnect();
      throw new Error(
        `journey timed out after ${journeyTimeoutMs}ms with ${pending.length} pending update(s)`
      );
    }
  }

  const totalMs = performance.now() - start;
  const longestFreezeMs = stopHeartbeat();
  await acted;
  await nextFrame();
  await afterPaint();
  entries.push(...observer.takeRecords());
  observer.disconnect();

  return {
    commits: (window.reactCommits ?? 0) - commits,
    layoutShift: entries.reduce(
      (sum, { value }) => sum + (value ?? 0),
      0
    ),
    longestFreezeMs,
    markup: document.querySelector('main')?.innerHTML ?? '',
    staleFrames,
    totalMs,
    updateToPaintMs: median(updateToPaint),
    worstUpdateToPaintMs: Math.max(...updateToPaint),
  };
};
