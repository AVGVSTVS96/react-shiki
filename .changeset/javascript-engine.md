---
"react-shiki": minor
---

The full and web bundles now use JavaScript by default, avoiding a WebAssembly download. Both the default and `engine="javascript"` skip unsupported patterns, which can change highlighting for some grammars.

Set `engine="oniguruma"` throughout your app to keep the previous default. Each bundle shares its first engine and warns once in development if a later block requests a different one. For strict JavaScript matching, pass a shared `createJavaScriptRegexEngine({ forgiving: false })` instance. Custom highlighters and the core bundle are unchanged.
