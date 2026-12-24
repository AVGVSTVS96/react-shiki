---
"react-shiki": minor
---

Perf: code is highlighted during render once its language and theme are loaded. Later blocks paint highlighted on their first render instead of appearing a frame or two late and pushing the page down, changed code no longer shows its old version first, and a page of code blocks opened in a transition blocks the page far less. The first use of a language or theme still renders nothing until it has loaded, and server output is unchanged.

React output is now built straight from Shiki's tokens, with the same elements as before. Transformers, decorations and other options that need Shiki's HAST still get it.

Requires Shiki 4.8.2, which highlights two themes for little more than the price of one and has a much faster JavaScript engine.
