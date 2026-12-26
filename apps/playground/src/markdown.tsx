import type { ReactNode } from 'react';
import Markdown from 'react-markdown';
import type { Components } from 'react-markdown';
import { rehypeInlineCodeProperty, ShikiHighlighter } from 'react-shiki';
import type { Element } from 'react-shiki';

const codeText = (node: Element) =>
  node.children
    .map((child) => (child.type === 'text' ? child.value : ''))
    .join('')
    .replace(/\n$/u, '');

const components: Components = {
  pre: ({ children }): ReactNode => children,
  code({ node, className, children }) {
    if (!node || node.properties.inline === true) {
      return <code className={className}>{children}</code>;
    }

    const match = className?.match(/(?:^|\s)language-(?<name>\S+)/u);

    return (
      <ShikiHighlighter
        language={match?.groups?.name}
        theme="github-dark"
      >
        {codeText(node)}
      </ShikiHighlighter>
    );
  },
};

export function Message({ text }: { text: string }) {
  return (
    <Markdown
      components={components}
      rehypePlugins={[rehypeInlineCodeProperty]}
    >
      {text}
    </Markdown>
  );
}
