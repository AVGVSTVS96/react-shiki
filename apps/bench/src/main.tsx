import { startTransition } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { ShikiHighlighter } from 'react-shiki';
import type { ShikiHighlighterProps } from 'react-shiki';
import { Chat, createComponents, startReply, visibleCode } from './chat';
import { conversation, longestCode, reply } from './conversation';
import { measureJourney } from './probe';
import type { Sample } from './probe';

const params = new URLSearchParams(location.search);

const selected = params.get('engine');

const engine: ShikiHighlighterProps['engine'] =
  selected === 'javascript' || selected === 'oniguruma'
    ? selected
    : undefined;

const themes = {
  day: { dark: 'github-dark', light: 'github-light' },
  night: { dark: 'nord', light: 'vitesse-light' },
};

const components = createComponents({ engine, theme: themes.day });

type View =
  | { name: 'chat'; theme: keyof typeof themes }
  | { name: 'live'; code: string }
  | { name: 'conversation' }
  | { name: 'home' };

const chunkLength = 24;
const chunkMs = 16;
const deltaLength = 8;
const typed = 'const total = items.map((item) => item.price * 2);\n';

const sleep = async (ms: number) => {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
};

const App = ({ view }: { view: View }) => {
  if (view.name === 'home') {
    return <p>Pick a conversation.</p>;
  }

  if (view.name === 'live') {
    return (
      <ShikiHighlighter language="tsx" theme={themes.day} engine={engine}>
        {view.code}
      </ShikiHighlighter>
    );
  }

  if (view.name === 'conversation') {
    return <Chat components={components} />;
  }

  return conversation.map(({ code, language, prose }) => (
    <article key={prose}>
      <p>{prose}</p>
      <ShikiHighlighter
        language={language}
        theme={themes[view.theme]}
        engine={engine}
      >
        {code}
      </ShikiHighlighter>
    </article>
  ));
};

const main = document.createElement('main');

document.querySelector('#root')?.append(main);

const reactRoot = createRoot(main);

const show = (view: View) => {
  reactRoot.render(<App view={view} />);
};

show({ name: 'home' });

const highlightedBlocks = (theme: keyof typeof themes = 'day') => [
  ...main.querySelectorAll(`pre.shiki.${themes[theme].dark}`),
];

const chatIsHighlighted = (theme: keyof typeof themes) => () =>
  highlightedBlocks(theme).length === conversation.length;

const chat = async (
  theme: keyof typeof themes,
  schedule = (update: () => void) => {
    update();
  }
) =>
  await measureJourney((trackUpdate) => {
    trackUpdate(chatIsHighlighted(theme));
    schedule(() => {
      show({ name: 'chat', theme });
    });
  });

const grow = async (
  from: string,
  text: string,
  step: number,
  ms: number
) =>
  await measureJourney(async (trackUpdate) => {
    for (let end = step; end < text.length + step; end += step) {
      const code = from + text.slice(0, end);

      trackUpdate(
        () =>
          (highlightedBlocks()[0]?.textContent.length ?? 0) >= code.length
      );
      show({ code, name: 'live' });
      await sleep(ms);
    }
  });

const blocksLength = () =>
  highlightedBlocks().reduce(
    (sum, { textContent }) => sum + textContent.length,
    0
  );

const streamReply = async () => {
  const before = blocksLength();
  const { push, end } = await startReply(main);

  return await measureJourney(async (trackUpdate) => {
    let previous = 0;

    for (let at = 0; at < reply.length; at += deltaLength) {
      const expected = visibleCode(
        reply.slice(0, at + deltaLength)
      ).length;

      if (expected > previous) {
        trackUpdate(() => blocksLength() - before >= expected);
        previous = expected;
      }

      push(reply.slice(at, at + deltaLength));
      await sleep(chunkMs);
    }

    end();
  });
};

const settle = async (view: View) => {
  flushSync(() => {
    show(view);
  });
  await sleep(300);
};

const draft = `${longestCode}\n`;

interface Journey {
  prepare: () => Promise<void>;
  run: () => Promise<Sample>;
}

const journeys = {
  'first visit': {
    prepare: async () => {
      await settle({ name: 'home' });
    },
    run: async () => await chat('day'),
  },
  'reopen chat': {
    prepare: async () => {
      await chat('day');
      await settle({ name: 'home' });
    },
    run: async () => await chat('day'),
  },
  'reopen chat in a transition': {
    prepare: async () => {
      await chat('day');
      await settle({ name: 'home' });
    },
    run: async () => await chat('day', startTransition),
  },
  'stream reply': {
    prepare: async () => {
      await chat('day');
      await settle({ name: 'home' });
    },
    run: async () => await grow('', longestCode, chunkLength, chunkMs),
  },
  'chat with a model': {
    prepare: async () => {
      await chat('day');
      await settle({ name: 'conversation' });
    },
    run: streamReply,
  },
  'switch theme': {
    prepare: async () => {
      await chat('night');
      await chat('day');
    },
    run: async () => await chat('night'),
  },
  'type in editor': {
    prepare: async () => {
      await chat('day');
      await settle({ code: draft, name: 'live' });
    },
    run: async () => await grow(draft, typed, 1, 60),
  },
} satisfies Record<string, Journey>;

const isJourney = (name: string): name is keyof typeof journeys =>
  Object.hasOwn(journeys, name);

const find = (name: string) => {
  if (!isJourney(name)) {
    throw new Error(`unknown journey ${name}`);
  }

  return journeys[name];
};

window.prepare = async (name) => {
  await find(name).prepare();
};

window.measure = async (name) => await find(name).run();
