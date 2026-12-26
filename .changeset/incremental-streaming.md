---
"react-shiki": patch
---

Reuse completed lines as code arrives. React and token output automatically resume highlighting from the unfinished line. Changing line numbers or highlighted lines can also reuse the existing tokens.

HTML output and features that need Shiki's full markup, including custom transformers, still process the whole block.
