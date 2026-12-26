import { memo } from 'react';
import { useChat } from '@ai-sdk/react';
import type { ChatTransport, UIMessage, UIMessageChunk } from 'ai';
import Markdown from 'react-markdown';
import type { Components } from 'react-markdown';
import { ShikiHighlighter } from 'react-shiki';
import type { ShikiHighlighterProps } from 'react-shiki';
import { history } from './conversation';

interface MessageProps {
  components: Components;
  message: UIMessage;
}

type Look = Pick<ShikiHighlighterProps, 'engine' | 'theme'>;

export const createComponents = ({
  engine,
  theme,
}: Look): Components => ({
  code: ({ className, node }) => {
    const language = /language-(?<name>\w+)/u.exec(className ?? '')
      ?.groups?.name;

    const text = (node?.children ?? [])
      .map((child) => (child.type === 'text' ? child.value : ''))
      .join('');

    return language ? (
      <ShikiHighlighter engine={engine} language={language} theme={theme}>
        {text.trim()}
      </ShikiHighlighter>
    ) : (
      <code>{text}</code>
    );
  },
  pre: ({ children }) => <div>{children}</div>,
});

const messages: UIMessage[] = [
  {
    id: 'question',
    parts: [{ text: 'How do I use it?', type: 'text' }],
    role: 'user',
  },
  {
    id: 'answer',
    parts: [{ text: history, type: 'text' }],
    role: 'assistant',
  },
];

let connect: (
  reply: ReadableStreamDefaultController<UIMessageChunk>
) => void;

const transport: ChatTransport<UIMessage> = {
  reconnectToStream: async () => null,
  sendMessages: async () =>
    new ReadableStream<UIMessageChunk>({
      start: (reply) => {
        connect(reply);
      },
    }),
};

const MessageArticle = ({
  components,
  message: { id, parts, role },
}: MessageProps) => (
  <article data-role={role}>
    {parts.map((part, index) =>
      part.type === 'text' ? (
        <Markdown key={`${id}-${index}`} components={components}>
          {part.text}
        </Markdown>
      ) : null
    )}
  </article>
);

const Message = memo(MessageArticle);

export const Chat = ({
  components,
}: Pick<MessageProps, 'components'>) => {
  const chat = useChat({ messages, transport });

  return (
    <section
      style={{
        display: 'flex',
        flexDirection: 'column-reverse',
        height: '100vh',
        overflow: 'auto',
      }}
    >
      <div>
        {chat.messages.map((message) => (
          <Message
            key={message.id}
            components={components}
            message={message}
          />
        ))}
        <button
          type="button"
          onClick={() => {
            void chat.sendMessage({ text: 'Show me an example.' });
          }}
        >
          Send
        </button>
      </div>
    </section>
  );
};

const id = 'reply';

export const startReply = async (root: HTMLElement) => {
  const connected = new Promise<
    ReadableStreamDefaultController<UIMessageChunk>
  >((resolve) => {
    connect = resolve;
  });

  root.querySelector('button')?.click();
  const reply = await connected;
  reply.enqueue({ type: 'start' });
  reply.enqueue({ id, type: 'text-start' });

  return {
    end: () => {
      reply.enqueue({ id, type: 'text-end' });
      reply.enqueue({ type: 'finish' });
      reply.close();
    },
    push: (delta: string) => {
      reply.enqueue({ delta, id, type: 'text-delta' });
    },
  };
};

export const visibleCode = (reply: string) =>
  [...reply.matchAll(/^```\w+\n(?<code>[\s\S]*?)(?:^```|$(?![\s\S]))/gmu)]
    .map(({ groups }) =>
      (groups?.code ?? '').replace(/`{1,2}$/u, '').trim()
    )
    .join('');
