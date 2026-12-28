import { mkdir, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import react from '@vitejs/plugin-react';
import { chromium } from 'playwright';
import type { Browser } from 'playwright';
import { build, preview } from 'vite';
import budgets from './budgets.json' with { type: 'json' };
import type { Sample } from './src/probe.ts';
import { changeInterval, median, quantile } from './src/stats.ts';

const root = import.meta.dirname;

const variants = {
  released: 'react-shiki-released',
  workspace: 'react-shiki',
};

type Variant = keyof typeof variants;

const journeys = [
  'first visit',
  'reopen chat',
  'reopen chat in a transition',
  'switch theme',
  'type in editor',
  'stream reply',
  'chat with a model',
];

const { values: flags } = parseArgs({
  options: {
    control: { type: 'boolean', default: false },
    counts: { type: 'boolean', default: false },
    engine: { type: 'string', default: 'default' },
    journey: { type: 'string', multiple: true, default: journeys },
    runs: { type: 'string', default: '10' },
    slowdown: { type: 'string', default: '4' },
    variant: { type: 'string', default: 'workspace' },
  },
});

if (!['default', 'javascript', 'oniguruma'].includes(flags.engine)) {
  throw new Error('Expected --engine default, javascript or oniguruma');
}

console.log(
  flags.engine === 'default'
    ? 'Using each build’s default engine'
    : `Using the ${flags.engine} engine`
);

interface Measured extends Sample {
  busyMs: number;
}

const serve = async (variant: Variant) => {
  const outDir = `${root}/dist/${variant}`;

  await build({
    root,
    logLevel: 'error',
    plugins: [react()],
    build: { outDir, emptyOutDir: true, chunkSizeWarningLimit: 10_000 },
    resolve: {
      alias: [{ find: /^react-shiki$/u, replacement: variants[variant] }],
      dedupe: ['react', 'react-dom'],
    },
  });

  const server = await preview({
    root,
    logLevel: 'error',
    build: { outDir },
    preview: { port: 0 },
  });

  const url = server.resolvedUrls?.local[0];

  if (!url) {
    await server.close();
    throw new Error(`no preview url for ${variant}`);
  }

  return { server, url };
};

const readMetrics = async (
  send: (method: 'Performance.getMetrics') => Promise<{
    metrics: { name: string; value: number }[];
  }>
) => {
  const { metrics } = await send('Performance.getMetrics');
  const byName = new Map(metrics.map(({ name, value }) => [name, value]));

  return (name: string) => byName.get(name) ?? 0;
};

const sample = async (
  browser: Browser,
  url: string,
  journey: string,
  slowdown: number
): Promise<Measured> => {
  const context = await browser.newContext();

  try {
    const page = await context.newPage();
    const failures: string[] = [];
    page.on('pageerror', ({ message }) => failures.push(message));
    page.on('console', (message) => {
      if (message.type() === 'error') {
        failures.push(message.text());
      }
    });

    await page.addInitScript(() => {
      Object.assign(window, {
        __REACT_DEVTOOLS_GLOBAL_HOOK__: {
          inject: () => 1,
          onCommitFiberRoot: () => {
            window.reactCommits = (window.reactCommits ?? 0) + 1;
          },
          onCommitFiberUnmount: () => null,
          supportsFiber: true,
        },
      });
    });

    await page.goto(`${url}?engine=${flags.engine}`);

    await page.evaluate(async (name) => {
      await window.prepare(name);
    }, journey);

    const devtools = await context.newCDPSession(page);
    await devtools.send('Performance.enable');
    await devtools.send('Emulation.setCPUThrottlingRate', {
      rate: slowdown,
    });

    const before = await readMetrics(
      async (method) => await devtools.send(method)
    );

    const result = await page.evaluate(
      async (name) => await window.measure(name),
      journey
    );

    const after = await readMetrics(
      async (method) => await devtools.send(method)
    );

    const spent = (name: string) => after(name) - before(name);

    if (failures.length > 0) {
      throw new Error(`${journey}: ${failures.join('\n')}`);
    }

    return {
      ...result,
      busyMs: spent('TaskDuration') * 1000,
    };
  } finally {
    await context.close();
  }
};

const metrics = [
  'updateToPaintMs',
  'worstUpdateToPaintMs',
  'staleFrames',
  'totalMs',
  'busyMs',
  'longestFreezeMs',
  'commits',
  'layoutShift',
] as const;

const round = (value: number) => Number(value.toFixed(2));

const report = (
  journey: string,
  before: Measured[],
  after: Measured[]
) => {
  console.log(`\n${journey}`);

  console.table(
    Object.fromEntries(
      metrics.map((metric) => {
        const old = before.map((run) => run[metric]);
        const now = after.map((run) => run[metric]);
        const { low, high } = changeInterval(old, now);

        return [
          metric,
          {
            before: round(median(old)),
            'before p95': round(quantile(old, 0.95)),
            after: round(median(now)),
            'after p95': round(quantile(now, 0.95)),
            'median difference (95% CI)': `${round(low)} to ${round(high)}`,
          },
        ];
      })
    )
  );
};

const compare = async (browser: Browser) => {
  const released = await serve(flags.control ? 'workspace' : 'released');
  let workspace: Awaited<ReturnType<typeof serve>> | undefined;
  const results: Record<string, Record<Variant, Measured[]>> = {};

  try {
    workspace = await serve('workspace');

    for (const journey of flags.journey) {
      const pair: Record<Variant, Measured[]> = {
        released: [],
        workspace: [],
      };

      for (let run = 0; run < Number(flags.runs); run += 1) {
        const order: Variant[] = ['released', 'workspace'];

        for (const variant of run % 2 === 0
          ? order
          : order.toReversed()) {
          const { url } = variant === 'released' ? released : workspace;
          const slowdown = Number(flags.slowdown);
          pair[variant].push(
            await sample(browser, url, journey, slowdown)
          );
        }
      }

      const markups = new Set(
        [...pair.released, ...pair.workspace].map(({ markup }) => markup)
      );

      if (markups.size !== 1) {
        throw new Error(
          `${journey}: the versions rendered different HTML`
        );
      }

      report(journey, pair.released, pair.workspace);
      results[journey] = pair;
    }

    await mkdir(`${root}/results`, { recursive: true });
    await writeFile(
      `${root}/results/latest.json`,
      JSON.stringify({ flags, results }, [
        'flags',
        'results',
        ...Object.keys(flags),
        ...flags.journey,
        ...Object.keys(variants),
        ...metrics,
      ])
    );
  } finally {
    await Promise.all([
      released.server.close(),
      workspace?.server.close(),
    ]);
  }
};

const checkCounts = async (browser: Browser) => {
  const { server, url } = await serve(
    flags.variant === 'released' ? 'released' : 'workspace'
  );

  try {
    for (const [journey, budget] of Object.entries(budgets)) {
      const { commits, layoutShift } = await sample(
        browser,
        url,
        journey,
        1
      );

      const limit = 'commits' in budget ? budget.commits : undefined;

      const isOver =
        commits === 0 ||
        (limit !== undefined && commits > limit) ||
        layoutShift > budget.layoutShift;

      const count = limit === undefined ? commits : `${commits}/${limit}`;
      console.log(
        `${isOver ? '✗' : '✓'} ${journey}: ${count} React commits, ${layoutShift.toFixed(3)}/${budget.layoutShift} layout shift`
      );

      if (commits === 0) {
        console.error(
          `${journey}: React commit counter reported 0 commits; DevTools hook instrumentation may be broken`
        );
      }

      if (isOver) {
        process.exitCode = 1;
      }
    }
  } finally {
    await server.close();
  }
};

const browser = await chromium.launch();

try {
  await (flags.counts ? checkCounts(browser) : compare(browser));
} finally {
  await browser.close();
}
