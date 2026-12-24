---
"react-shiki": patch
---

Perf: highlight synchronously during render once the language and theme are loaded, and build React elements directly from Shiki tokens instead of going through HAST.

- Warm code blocks paint highlighted on their first render with no empty flash or layout shift, and code/theme updates paint without flashing stale output.
- Mounting multiple blocks inside a React transition (`startTransition`) lets React yield between blocks, reducing main-thread blocking.
- Cold loads (unloaded language or theme) still load asynchronously, and SSR/hydration output is unchanged.
- Options that require Shiki's HAST pipeline (`transformers`, `decorations`, `structure: 'inline'`, `mergeWhitespaces: 'never'`, `mergeSameStyleTokens`) fall back to `codeToHast` with identical output.
- Bumps the `shiki` dependency floor to `^4.8.2`.
