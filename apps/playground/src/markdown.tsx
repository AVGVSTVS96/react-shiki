import type { ReactNode } from 'react';
import Markdown from 'react-markdown';
import type { Components } from 'react-markdown';
import { isInlineCode, ShikiHighlighter } from 'react-shiki';

const components: Components = {
  pre: ({ children }): ReactNode => children,
  code({ node, className, children }) {
    if (!node || isInlineCode(node)) {
      return <code className={className}>{children}</code>;
    }

    const code = node.children
      .map((child) => (child.type === 'text' ? child.value : ''))
      .join('');

    const match = className?.match(/(?:^|\s)language-(?<name>\S+)/u);

    return (
      <ShikiHighlighter
        language={match?.groups?.name}
        theme="github-dark"
      >
        {code.replace(/\n$/u, '')}
      </ShikiHighlighter>
    );
  },
};

export function Message({ text }: { text: string }) {
  return <Markdown components={components}>{text}</Markdown>;
}
