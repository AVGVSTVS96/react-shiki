---
"react-shiki": minor
---

Highlight code on the first client render when the language and named theme are loaded. React output now uses Shiki tokens directly for common options. Setting `delay` still defers the first highlight.

**Breaking change.** Transformers and decoration callbacks now run during rendering. Keep them free of side effects because React can retry a render. These callbacks bypass the shared cache.

Keep cached results separate across highlighters, grammars and grammar states. Add the multi-theme `colorsRendering` option to the component and hook types.
