---
"react-shiki": minor
---

**Breaking change.** React and React DOM 18 or later are now required. If you use TypeScript, update the React types to match.

Replace `customLanguages` with `preloadLanguages` in both JavaScript and TypeScript. If you used both, combine their entries in one array with custom registrations first. You can still pass a grammar directly as `language`.

Inline grammar loaders no longer trigger an endless reload. Changing a grammar import promise now loads the replacement.
