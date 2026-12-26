---
"react-shiki": minor
---

Show highlighted code on the first render when the language and named theme are ready. React output now uses Shiki tokens directly when possible.

Custom transformers now run during rendering and bypass the shared cache. Keep them free of side effects because React can retry a render. Blocks using different highlighter instances can safely share a cache.

Add Shiki's multi-theme `colorsRendering` option to the component and hook types.
