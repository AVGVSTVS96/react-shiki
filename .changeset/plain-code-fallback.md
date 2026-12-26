---
"react-shiki": minor
---

**Breaking change.** `ShikiHighlighter` now shows the original code while highlighting loads, including in server-rendered HTML. Pass `fallback={null}` to keep the code area empty, or supply a placeholder. If a transformer hides or replaces part of the source, choose a fallback that is safe to display before the transformer runs.

`useShikiHighlighter` still returns `null` until the first highlight is ready.
