---
"react-shiki": patch
---

Reuse completed lines as code streams in. Pass the full text received so far to the component or hook. React and token output resume at the unfinished line. Changes to line numbers, highlighted lines and block attributes reuse existing tokens.

HTML output and React features that require Shiki’s full markup, including custom transformers, still process the whole block.
