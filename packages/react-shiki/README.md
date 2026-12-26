# 🎨 react-shiki

Syntax highlighting for React with [Shiki](https://shiki.style/). Render a complete code block or pass the text as it streams in.

<!--toc:start-->
- [🎨 react-shiki](#-react-shiki)
  - [Features](#features)
  - [Installation](#installation)
    - [Upgrading to 0.12](#upgrading-to-012)
  - [Usage](#usage)
  - [Bundle Options](#bundle-options)
    - [`react-shiki` (Full Bundle)](#react-shiki-full-bundle)
    - [`react-shiki/web` (Web Bundle)](#react-shikiweb-web-bundle)
    - [`react-shiki/core` (Minimal Bundle)](#react-shikicore-minimal-bundle)
    - [RegExp Engines](#regexp-engines)
      - [Full and Web Bundles](#full-and-web-bundles)
      - [Custom Highlighters (Core Bundle)](#custom-highlighters-core-bundle)
        - [JavaScript Raw Engine](#javascript-raw-engine)
  - [Output Formats](#output-formats)
  - [Configuration](#configuration)
    - [Common Configuration Options](#common-configuration-options)
      - [react-shiki Options](#react-shiki-options)
      - [Shiki Pass-through Options](#shiki-pass-through-options)
    - [Component-specific Props](#component-specific-props)
    - [Embedded Language Highlighting](#embedded-language-highlighting)
    - [Multi-theme Support](#multi-theme-support)
      - [Making Themes Reactive](#making-themes-reactive)
        - [Option 1: Using `light-dark()` Function (Recommended)](#option-1-using-light-dark-function-recommended)
        - [Option 2: CSS Theme Switching](#option-2-css-theme-switching)
    - [Custom Themes](#custom-themes)
    - [Custom Languages](#custom-languages)
      - [Preloading Languages](#preloading-languages)
    - [Language Aliases](#language-aliases)
    - [Custom Transformers](#custom-transformers)
    - [Line Numbers](#line-numbers)
  - [Integration](#integration)
    - [Integration with react-markdown](#integration-with-react-markdown)
    - [Handling Inline Code](#handling-inline-code)
  - [Performance](#performance)
    - [Rendering Performance](#rendering-performance)
    - [Streaming](#streaming)
    - [Throttling Real-time Highlighting](#throttling-real-time-highlighting)
    - [Caching Across Remounts](#caching-across-remounts)
<!--toc:end-->

## Features

- 🖼️ Use the `ShikiHighlighter` component or render the result of `useShikiHighlighter` yourself.
- 🚰 Pass a complete block or stream in code. React output reuses completed lines as the code grows.
- 📦 Load languages and themes on demand, or supply a custom highlighter with the core bundle.
- 🎨 Combine themes, add line numbers, highlight lines or apply Shiki transformers.
- 🧬 Highlight embedded code, such as a TypeScript example inside Markdown.

## Installation

Use React and React DOM 18 or later. For TypeScript, install the latest `@types/react` and `@types/react-dom` for your React major version.

```bash
npm i react-shiki
```

### Upgrading to 0.12

Rename `customLanguages` to [`preloadLanguages`](#preloading-languages) in both JavaScript and TypeScript. If you used both, combine the entries in one array with custom registrations first. You can still pass a grammar directly as `language`.

The [default engine](#full-and-web-bundles) is now JavaScript. It skips unsupported patterns. Set `engine="oniguruma"` throughout your app to keep the previous engine.

The component [shows the source while loading](#rendering-performance), including in server-rendered HTML. Pass `fallback={null}` to keep the code area empty. If a transformer hides sensitive content, remove that content before passing the source to the component.

[Transformers and decoration callbacks](#custom-transformers) now run during rendering. Keep them free of side effects because React may retry a render.

## Usage

The component displays the source while Shiki loads. Once the language and theme are ready, it replaces the plain text with highlighted code.

```tsx
import ShikiHighlighter from 'react-shiki';

export function CodeBlock({ code }: { code: string }) {
  return (
    <ShikiHighlighter language="tsx" theme="github-dark">
      {code}
    </ShikiHighlighter>
  );
}
```

Use the hook to control the wrapper or loading state. It returns `null` until the first highlight is ready.

```tsx
import { useShikiHighlighter } from 'react-shiki';

export function CodeBlock({ code }: { code: string }) {
  const highlighted = useShikiHighlighter(code, 'tsx', 'github-dark');

  return highlighted ?? <pre>{code}</pre>;
}
```

## Bundle Options

The full and web bundles load languages and themes on demand. Choose the smallest bundle that covers the languages you need.

### `react-shiki` (Full Bundle)

Use the full bundle when your users can submit code in any of Shiki’s [languages](https://shiki.style/languages).

```tsx
import ShikiHighlighter from 'react-shiki';
```

### `react-shiki/web` (Web Bundle)

If you only need [web languages](https://shiki.style/guide/bundles#shiki-bundle-web) such as HTML, CSS, TypeScript and Markdown, change the import. The component and hook work the same way.

```tsx
import ShikiHighlighter from 'react-shiki/web';
```

### `react-shiki/core` (Minimal Bundle)

Choose the engine, grammars and themes yourself. Create the highlighter once and share it across blocks.

```tsx
import ShikiHighlighter, {
  createHighlighterCore,
  createJavaScriptRegexEngine,
} from 'react-shiki/core';

const highlighter = await createHighlighterCore({
  themes: [import('@shikijs/themes/nord')],
  langs: [import('@shikijs/langs/typescript')],
  engine: createJavaScriptRegexEngine(),
});

function CodeBlock({ code }: { code: string }) {
  return (
    <ShikiHighlighter highlighter={highlighter} language="typescript" theme="nord">
      {code}
    </ShikiHighlighter>
  );
}
```

### RegExp Engines

#### Full and Web Bundles

Starting in 0.12, the full and web bundles use JavaScript by default. This avoids a WebAssembly download. Both the default and `engine="javascript"` use [forgiving mode](https://shiki.style/guide/regex-engines#use-with-unsupported-languages), which skips patterns the engine cannot convert. Some grammars may highlight differently. See [Shiki’s compatibility table](https://shiki.style/references/engine-js-compat).

To keep the previous default, select Oniguruma throughout your app.

```tsx
<ShikiHighlighter language="typescript" theme="github-dark" engine="oniguruma">
  {code}
</ShikiHighlighter>
```

The hook accepts the same option.

```tsx
const result = useShikiHighlighter(code, 'typescript', 'github-dark', {
  engine: 'oniguruma',
});
```

Each bundle shares one highlighter. The first block to load it chooses the engine. Later blocks can omit `engine` to reuse it. A conflicting choice is ignored and triggers one warning per bundle in development. Pass a custom `highlighter` if a block needs its own engine.

To make unsupported patterns throw, create a strict JavaScript engine once at module scope and pass it to the component or hook.

```tsx
import { createJavaScriptRegexEngine } from 'react-shiki';

const engine = createJavaScriptRegexEngine({ forgiving: false });
```

#### Custom Highlighters (Core Bundle)

When you supply a highlighter, it controls the engine. To use Oniguruma in the [core example](#react-shikicore-minimal-bundle), import `createOnigurumaEngine` from `react-shiki/core` and set `engine` to `createOnigurumaEngine(import('shiki/wasm'))` in `createHighlighterCore`.

##### JavaScript Raw Engine

The raw engine skips runtime pattern conversion. It requires [precompiled grammars](https://shiki.style/guide/regex-engines#pre-compiled-languages), so use it with a custom highlighter. Check the result for your languages before shipping. [Shiki issue #918](https://github.com/shikijs/shiki/issues/918) documents highlighting differences in some grammars.

```tsx
import { createHighlighterCore, createJavaScriptRawEngine } from 'react-shiki/core';

const highlighter = await createHighlighterCore({
  themes: [import('@shikijs/themes/github-dark')],
  langs: [import('@shikijs/langs-precompiled/typescript')],
  engine: createJavaScriptRawEngine(),
});
```

## Output Formats

**React elements** are the default. React can reuse completed lines as code [streams in](#streaming).

**HTML** is available from both the hook and the component. The hook returns a string. The component inserts that string with `dangerouslySetInnerHTML`, replacing the block’s contents when the markup changes. Only use HTML output with trusted inputs, including transformers and metadata.

```tsx
const html = useShikiHighlighter(code, 'tsx', 'github-dark', {
  outputFormat: 'html',
});

<ShikiHighlighter language="tsx" theme="github-dark" outputFormat="html">
  {code}
</ShikiHighlighter>
```

**Tokens** are an experimental hook option for custom renderers. Each line is an array of Shiki tokens. The hook skips transformers, decorations and markup options such as `structure` and line numbers.

```tsx
const result = useShikiHighlighter(code, 'tsx', 'github-dark', {
  outputFormat: 'tokens',
});

const lines = result?.tokens;
```

## Configuration

### Common Configuration Options

Pass the code as the component’s children and set `language` and `theme` as props. The hook takes these three inputs as positional arguments.

| Input               | Type               | Default         | Description                                                                   |
| ------------------- | ------------------ | --------------- | ----------------------------------------------------------------------------- |
| `code`            | `string`           | -               | Code to highlight                                                               |
| `language`          | `string \| object` | -               | Language to highlight, built-in or custom TextMate grammar object             |
| `theme`             | `string \| object` | -               | A named theme, a custom TextMate theme or a map of themes |

#### react-shiki Options

| Option              | Type               | Default         | Description                                                                   |
| ------------------- | ------------------ | --------------- | ----------------------------------------------------------------------------- |
| `delay`             | `number`           | -               | Minimum time between highlights (in milliseconds), no throttling by default   |
| `cache`             | `Map`              | -               | Keeps highlighted output across unmounts, see [Caching Across Remounts](#caching-across-remounts) |
| `engine`            | `'javascript' \| 'oniguruma' \| Awaitable<RegexEngine>` | `'javascript'` | The first block to load a bundle chooses its [engine](#regexp-engines). |
| `highlighter`       | `Highlighter \| HighlighterCore` | -  | Custom highlighter instance, required for the core bundle                     |
| `outputFormat`      | `'react' \| 'html' \| 'tokens'` | `'react'` | [Tokens](#output-formats) are experimental and available only from the hook. |
| `preloadLanguages`  | `PreloadLanguage \| PreloadLanguage[]` | `[]` | Preload bundled language IDs, custom grammars or dynamic imports. |
| `showLineNumbers`   | `boolean`          | `false`         | Display line numbers alongside code                                           |
| `startingLineNumber` | `number`           | `1`             | Starting line number when line numbers are enabled                           |
| `highlightLineNumbers` | `number[]`     | -               | Displayed line numbers to highlight                                           |

#### Shiki Pass-through Options

React output supports Shiki’s `codeToHast` options. HTML and token output use the options for `codeToHtml` and `codeToTokens` respectively.

| Option | Default | What it controls |
| --- | --- | --- |
| `transformers` | `[]` | [Callbacks](#custom-transformers) that change the highlighted markup |
| `decorations` | `[]` | Ranges of code to wrap |
| `defaultColor` | `'light'` | The initial colors for [multiple themes](#multi-theme-support). Set to `false` to omit the default colors. |
| `cssVariablePrefix` | `'--shiki-'` | Prefix for theme variables |
| `colorsRendering` | `'css-vars'` | Set to `'none'` to emit only the default theme’s colors. |
| `langAlias` | `{}` | [Aliases](#language-aliases) for language names |
| `structure` | `'classic'` | Use `'inline'` to render spans and line breaks without a `<pre>`. |
| `tabindex` | `0` | Tab order for the code block |
| `meta` | `{}` | Metadata for the block and its transformers |

### Component-specific Props

Use these props to control the wrapper, language label and loading state.

| Prop               | Type        | Default    | Description                                                |
| ------------------ | ----------- | ---------- | ---------------------------------------------------------- |
| `fallback`         | `ReactNode` | Plain code | Content shown until the first highlight is ready           |
| `showLanguage`     | `boolean`   | `true`     | Displays language label in top-right corner                |
| `addDefaultStyles` | `boolean`   | `true`     | Adds minimal default styling to the highlighted code block |
| `as`               | `React.ElementType` | `'div'` | Wrapper element or component |
| `className`        | `string`    | -          | Custom class name for the code block                       |
| `langClassName`    | `string`    | -          | Class name for styling the language label                  |
| `style`            | `object`    | -          | Inline style object for the code block                     |
| `langStyle`        | `object`    | -          | Inline style object for the language label                 |

### Embedded Language Highlighting

The full and web bundles use Shiki’s `guessEmbeddedLanguages` to load embedded languages on demand. For example, a TypeScript block inside Markdown can load the TypeScript grammar automatically. With a custom highlighter, load both grammars yourself.

### Multi-theme Support

Pass a map of theme names to `theme`. Set `defaultColor` to choose the initial colors.

```tsx
<ShikiHighlighter
  language="tsx"
  theme={{
    light: "github-light",
    dark: "github-dark",
    dim: "github-dark-dimmed",
  }}
  defaultColor="dark"
>
  {code}
</ShikiHighlighter>
```

The hook accepts the same map as its third argument.

```tsx
const highlightedCode = useShikiHighlighter(
  code,
  "tsx",
  {
    light: "github-light",
    dark: "github-dark",
    dim: "github-dark-dimmed",
  },
  {
    defaultColor: "dark",
  }
);
```

#### Making Themes Reactive

##### Option 1: Using `light-dark()` Function (Recommended)

Set `defaultColor="light-dark()"` to follow the page’s CSS `color-scheme`.

```tsx
// Component
<ShikiHighlighter
  language="tsx"
  theme={{
    light: "github-light",
    dark: "github-dark",
  }}
  defaultColor="light-dark()"
>
  {code}
</ShikiHighlighter>

// Hook
const highlightedCode = useShikiHighlighter(code, "tsx", {
  light: "github-light",
  dark: "github-dark",
}, {
  defaultColor: "light-dark()"
});
```

To follow the visitor’s preference, allow both color schemes.

```css
:root {
  color-scheme: light dark;
}
```

If your app has a theme switcher, set `color-scheme` to `light` or `dark` when the visitor chooses a theme.

##### Option 2: CSS Theme Switching

For browsers that [lack `light-dark()`](https://caniuse.com/wf-light-dark), use [Shiki’s CSS variables](https://shiki.style/guide/dual-themes) to switch themes with a media query or a class.

### Custom Themes

Custom themes can be passed as a TextMate theme JavaScript object ([example](https://github.com/antfu/textmate-grammars-themes/blob/main/packages/tm-themes/themes/dark-plus.json)).

```tsx
import tokyoNight from "../styles/tokyo-night.json";

// Component
<ShikiHighlighter language="tsx" theme={tokyoNight}>
  {code}
</ShikiHighlighter>

// Hook
const highlightedCode = useShikiHighlighter(code, "tsx", tokyoNight);
```

With `react-shiki/core`, import the theme when creating the highlighter and reference it by name.

```tsx
const highlighter = await createHighlighterCore({
  themes: [import("../styles/tokyo-night.json")],
  langs: [import("@shikijs/langs/tsx")],
  engine: createJavaScriptRegexEngine(),
});

// Component
<ShikiHighlighter highlighter={highlighter} language="tsx" theme="tokyo-night">
  {code}
</ShikiHighlighter>

// Hook
const highlightedCode = useShikiHighlighter(code, "tsx", "tokyo-night", {
  highlighter,
});
```

### Custom Languages

Custom languages should be passed as a TextMate grammar JavaScript object ([example](https://github.com/shikijs/textmate-grammars-themes/blob/main/packages/tm-grammars/grammars/typescript.json)).
```tsx
import mcfunction from "../langs/mcfunction.tmLanguage.json";

// Component
<ShikiHighlighter language={mcfunction} theme="github-dark">
  {code}
</ShikiHighlighter>

// Hook
const highlightedCode = useShikiHighlighter(code, mcfunction, "github-dark");
```

Passing grammar objects as props works with the full and web bundles, where react-shiki creates the highlighter and loads them for you. To keep custom grammars out of the main bundle, pass them as dynamic imports via `preloadLanguages` and reference them by name — see [Preloading Languages](#preloading-languages).

With the core bundle, import grammars when you create the highlighter.

```tsx
const highlighter = await createHighlighterCore({
  themes: [import("@shikijs/themes/github-dark")],
  langs: [import("../langs/mcfunction.tmLanguage.json")],
  engine: createJavaScriptRegexEngine(),
});

// Component
<ShikiHighlighter highlighter={highlighter} language="mcfunction" theme="github-dark">
  {code}
</ShikiHighlighter>

// Hook
const highlightedCode = useShikiHighlighter(code, "mcfunction", "github-dark", {
  highlighter,
});
```

#### Preloading Languages

To make custom grammars available by name, pass them to `preloadLanguages` in the full or web bundle. Bundled languages load automatically.

```tsx
import mcfunction from "../langs/mcfunction.tmLanguage.json";
import bosque from "../langs/bosque.tmLanguage.json";

// Component
<ShikiHighlighter
  language="typescript"
  theme="github-dark"
  preloadLanguages={[mcfunction, bosque]}
>
  {code}
</ShikiHighlighter>

// Hook
const highlightedCode = useShikiHighlighter(code, "typescript", "github-dark", {
  preloadLanguages: [mcfunction, bosque],
});
```

Use dynamic imports to keep custom grammars out of your initial bundle. Define the loaders once outside the component so rerenders can reuse them. Reference each grammar by its `name` field.

```tsx
const preloadLanguages = [
  () => import("../langs/mcfunction.tmLanguage.json"),
  () => import("../langs/bosque.tmLanguage.json"),
];

<ShikiHighlighter
  language="mcfunction"
  theme="github-dark"
  preloadLanguages={preloadLanguages}
>
  {code}
</ShikiHighlighter>
```

An import promise starts loading as soon as you create it. A loader such as `() => import(...)` waits until react-shiki requests the preload. Shiki keeps the first grammar registered under each name. To switch to a revised grammar, give it a new name or supply a highlighter with that version loaded.

### Language Aliases

Use `langAlias` to map another name to a language.

```tsx
// Component
<ShikiHighlighter 
  language="indents" 
  theme="github-dark" 
  langAlias={{ indents: "python" }}
>
  {code}
</ShikiHighlighter>

// Hook
const highlightedCode = useShikiHighlighter(code, "indents", "github-dark", {
  langAlias: { indents: "python" },
});
```

### Custom Transformers

React can retry a render, so keep transformers and decoration callbacks free of side effects. Define the array outside the component or use `useMemo` if your callbacks depend on props. Recreating a callback on each render makes react-shiki highlight the block again.

```tsx
import { customTransformer } from "../utils/shikiTransformers";

const transformers = [customTransformer];

// Component
<ShikiHighlighter language="tsx" theme="github-dark" transformers={transformers}>
  {code}
</ShikiHighlighter>

// Hook
const highlightedCode = useShikiHighlighter(code, "tsx", "github-dark", {
  transformers,
});
```

### Line Numbers

Enable `showLineNumbers` to number each line. Use `startingLineNumber` to start at a different number.

```tsx
// Component
<ShikiHighlighter 
  language="javascript"
  theme="github-dark"
  showLineNumbers
  startingLineNumber={0} // default is 1
  highlightLineNumbers={[2, 4]}
>
  {code}
</ShikiHighlighter>

// Hook (line-number styles inject automatically when enabled)
const highlightedCode = useShikiHighlighter(code, "javascript", "github-dark", {
  showLineNumbers: true,
  startingLineNumber: 0,
  highlightLineNumbers: [2, 4],
});
```

`highlightLineNumbers` refers to the displayed numbers, including the offset from `startingLineNumber`.

The component installs its styles on mount. The hook only installs styles for line numbers and highlighted lines when you enable them. To style server-rendered code before hydration, import `react-shiki/css` in your app.

The default styles use `:where()` so your own selectors can override them. Target `.rs-line-number` or `.rs-highlighted-line` on individual lines, or set the following CSS variables on the wrapper.

```css
--rs-line-numbers-foreground: rgba(107, 114, 128, 0.5);
--rs-line-numbers-width: 2ch;
--rs-line-numbers-padding-left: 0ch;
--rs-line-numbers-padding-right: 2ch;
--rs-line-numbers-font-size: inherit;
--rs-line-numbers-font-weight: inherit;
--rs-line-numbers-opacity: 1;
--rs-highlighted-line-background: color-mix(in srgb, currentColor 10%, transparent);
--rs-highlighted-line-number-foreground: color-mix(in srgb, currentColor 65%, transparent);
```

With the default styles, line backgrounds extend across the horizontal padding of the `<pre>`. Without them, highlights cover the code area.

For example, add a class to change the color and width of the line numbers.

```tsx
<ShikiHighlighter
  className="example"
  language="javascript"
  theme="github-dark"
  showLineNumbers
>
  {code}
</ShikiHighlighter>
```

```css
.example {
  --rs-line-numbers-foreground: #60a5fa;
  --rs-line-numbers-width: 3ch;
}
```

## Integration

### Integration with react-markdown

Use `rehypeInlineCodeProperty` when streaming Markdown. It checks whether a `<code>` element is inside a `<pre>`, so an empty fenced block stays a block while the first line arrives.

Define the renderers outside your component so React can reuse them. Let `ShikiHighlighter` supply the `<pre>` and remove only the final newline Markdown adds. This preserves indentation.

```tsx
import type { ReactNode } from 'react';
import Markdown from 'react-markdown';
import type { Components } from 'react-markdown';
import { rehypeInlineCodeProperty, ShikiHighlighter } from 'react-shiki';
import type { Element } from 'react-shiki';

const codeText = (node: Element) =>
  node.children
    .map((child) => (child.type === 'text' ? child.value : ''))
    .join('')
    .replace(/\n$/u, '');

const components: Components = {
  pre: ({ children }): ReactNode => children,
  code({ node, className, children }) {
    if (!node || node.properties.inline === true) {
      return <code className={className}>{children}</code>;
    }

    const match = className?.match(/(?:^|\s)language-(?<name>\S+)/u);

    return (
      <ShikiHighlighter
        language={match?.groups?.name}
        theme="github-dark"
      >
        {codeText(node)}
      </ShikiHighlighter>
    );
  },
};

export function Message({ text }: { text: string }) {
  return (
    <Markdown
      components={components}
      rehypePlugins={[rehypeInlineCodeProperty]}
    >
      {text}
    </Markdown>
  );
}
```

### Handling Inline Code

For complete messages, `isInlineCode(node)` is a simpler option. It checks for a line break in the text. Nonempty fenced blocks end in a newline, but empty fences have none, so the helper treats them as inline.

To use the helper, import `isInlineCode` in place of `rehypeInlineCodeProperty`, omit `rehypePlugins` and replace `node.properties.inline === true` with `isInlineCode(node)`.

## Performance

### Rendering Performance

If the language and named theme are already loaded, the first client render can show highlighted code.

While the first highlight loads, `ShikiHighlighter` shows plain code with the same line numbering and highlighted lines. Server-rendered pages include that code in the initial HTML. Import `react-shiki/css` in your app to apply the default styles before hydration.

Pass `fallback={null}` to leave the code area empty or `fallback={<Skeleton />}` to show a placeholder. The language label stays visible unless you set `showLanguage={false}`. The hook returns `null` until the first highlight is ready.

> [!IMPORTANT]
> The default fallback displays the original source before transformers run. If a transformer hides content, remove it from the source first or supply a safe fallback.

When you change languages or themes, the previous highlight stays visible while the new language or theme loads.

Highlighting large amounts of code is still CPU-bound. When mounting many blocks at once, consider wrapping the update in a React [transition](https://react.dev/reference/react/startTransition) so React can yield between blocks.

By default, react-shiki builds React elements directly from Shiki tokens. It uses Shiki's full markup pipeline for transformers, decorations, inline output, `mergeWhitespaces: 'never'` and `mergeSameStyleTokens: true`.

### Streaming

Pass the full text received so far on each update. As more code arrives, react-shiki reuses completed lines and resumes highlighting at the unfinished line.

```tsx
<ShikiHighlighter language="tsx" theme="github-dark">
  {partialCode}
</ShikiHighlighter>
```

React output reuses elements for completed lines. With `outputFormat: 'tokens'`, each completed line keeps its token array, so a custom renderer can memoize by line. Treat those arrays as read-only.

Editing an earlier line or changing the language or theme restarts highlighting. Changing line numbers, highlighted lines or block attributes reuses the tokens. A long single line still needs to be highlighted on every update.

HTML output and React options that require [Shiki's full markup pipeline](#rendering-performance) process the whole block. ANSI and themes without unique names also use full highlighting.

### Throttling Real-time Highlighting

Set `delay` to the minimum interval between highlights in milliseconds. With a positive delay, the first highlight runs on the next timer tick. During the interval, the previous highlight stays visible until the latest update is ready. Cache hits are immediate.

```tsx
// With the component
<ShikiHighlighter language="tsx" theme="github-dark" delay={150}>
  {code}
</ShikiHighlighter>

// With the hook
const highlightedCode = useShikiHighlighter(code, "tsx", "github-dark", {
  delay: 150,
});
```

### Caching Across Remounts

Share a `Map` across blocks to reuse highlights when switching conversations or scrolling through a virtualized list.

```tsx
const cache = new Map();

<ShikiHighlighter language="tsx" theme="github-dark" cache={cache}>
  {code}
</ShikiHighlighter>
```

Each block stores its last displayed highlight on unmount. Intermediate updates while the block stays mounted never fill the cache. Custom transformers and decoration callbacks bypass the cache because their output can depend on other values.

Keep a cache per app or conversation. Call `cache.clear()` when you discard that content or replace a grammar or theme on a custom highlighter.

---

Made with ❤️ by [Bassim (AVGVSTVS96)](https://github.com/AVGVSTVS96)
