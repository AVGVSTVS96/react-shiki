---
"react-shiki": minor
---

React and React DOM 18 or later are now required. If you use TypeScript, update the corresponding React types as well.

Rename `customLanguages` to `preloadLanguages`. If you used both options, combine the grammars in one array. Put your custom registrations first to preserve their priority when names overlap.
