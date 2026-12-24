import markdown from '../fixtures/conversation.md?raw';

export interface Block {
  code: string;
  language: string;
  prose: string;
}

const fence =
  /(?<prose>.*)\n\n```(?<language>\w+)\n(?<code>[\s\S]*?)\n```/gu;

export const conversation: Block[] = [...markdown.matchAll(fence)].map(
  ({ groups }) => ({
    code: groups?.code ?? '',
    language: groups?.language ?? '',
    prose: groups?.prose ?? '',
  })
);

export const longestCode =
  conversation
    .map(({ code }) => code)
    .toSorted((a, b) => b.length - a.length)[0] ?? '';
