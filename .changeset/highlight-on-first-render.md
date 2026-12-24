---
"react-shiki": patch
---

Perf: highlight code synchronously during render when the language and theme are already loaded, and build React elements directly from Shiki tokens instead of going through HAST.

- Warm code blocks can render highlighted immediately without an empty flash or layout shift, and updates avoid an extra commit when everything needed is loaded.
- Existing transformers, decorations, cold loads, throttling, and server rendering keep their current behavior.
