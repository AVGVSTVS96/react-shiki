---
"react-shiki": patch
---

Perf: highlight growing code incrementally. While code is streamed in, `ShikiHighlighter` and `useShikiHighlighter` tokenize and render only new and unfinished lines, with no API change.

- Finished lines keep their tokens, React elements and DOM nodes; output is identical to highlighting the full code.
- Applies to React and token output. HTML output and options that require Shiki's HAST pipeline still highlight the full code on every update.
