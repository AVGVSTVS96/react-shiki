---
"react-shiki": minor
---

**Breaking change** — `ShikiHighlighter` now shows plain code while the first highlight loads, including during server rendering. Pass `fallback={null}` to keep the code area empty or supply a custom placeholder. `useShikiHighlighter` still returns `null` until the first highlight is ready.
