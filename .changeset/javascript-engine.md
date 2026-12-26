---
"react-shiki": minor
---

The full and web bundles now use JavaScript by default, so highlighting no longer requires a WebAssembly download. Both the default and `engine="javascript"` skip unsupported patterns. Some grammars may highlight differently.

Set `engine="oniguruma"` throughout your app to keep the previous default. For strict JavaScript matching, share an engine created with `createJavaScriptRegexEngine({ forgiving: false })`.

Each bundle keeps the first engine it loads and warns once in development about conflicting choices. Custom highlighters retain their own engine.
