---
"react-shiki": patch
---

Skip highlighting outdated code when a block changes or unmounts while Shiki loads. When switching `outputFormat`, the hook returns `null` until a result in the requested format is ready.

Keep code readable when an unknown language such as `constructor` appears in a block or a Markdown fence.

Fix TypeScript compatibility with `react-markdown` nodes in `isInlineCode` and expose Shiki’s existing `colorsRendering` option in the component and hook types.
