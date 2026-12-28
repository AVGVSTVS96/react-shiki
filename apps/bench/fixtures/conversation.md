Here’s how to get going — install the package first:

```bash
pnpm add react-shiki shiki
pnpm dev --port 5173
```

The component wraps the hook and adds a label, a ref and default styles:

```tsx
import { clsx } from 'clsx';

import type {
  HighlighterOptions,
  Language,
  OutputFormat,
  Theme,
  Themes,
  UseShikiHighlighter,
} from './types';
import { forwardRef } from 'react';
import { useComponentStyles } from './styles';

let warnedTokensOutputFormat = false;

/**
 * The component's props exclude `outputFormat: 'tokens'`, but plain-JS
 * callers can still pass it. Tokens are not renderable React children,
 * so fall back to 'react' instead of crashing the render.
 */
const resolveOutputFormat = (
  outputFormat: OutputFormat | undefined
): HighlighterOptions['outputFormat'] => {
  if (outputFormat !== 'tokens') {
    return outputFormat;
  }

  if (!warnedTokensOutputFormat) {
    warnedTokensOutputFormat = true;
    console.warn(
      "[react-shiki] outputFormat 'tokens' is only supported by the useShikiHighlighter hook, falling back to 'react'"
    );
  }

  return 'react';
};

/**
 * Props for the ShikiHighlighter component
 */
export interface ShikiHighlighterProps extends HighlighterOptions {
  /**
   * The programming language for syntax highlighting
   * Supports custom textmate grammar objects in addition to Shiki's bundled languages
   * @see https://shiki.style/languages
   */
  language: Language;

  /**
   * The code to be highlighted
   */
  children: string;

  /**
   * The color theme or themes for syntax highlighting
   * Supports single, dual, or multiple themes
   * Supports custom textmate theme objects in addition to Shiki's bundled themes
   *
   * @example
   * theme='github-dark' // single theme
   * theme={{ light: 'github-light', dark: 'github-dark' }} // multi-theme
   *
   * @see https://shiki.style/themes
   */
  theme: Theme | Themes;

  /**
   * Controls the application of default styles to the generated code blocks
   *
   * Default styles include padding, overflow handling, border radius, language label styling, and font settings
   * @default true
   */
  addDefaultStyles?: boolean;

  /**
   * Add custom inline styles to the generated code block
   */
  style?: React.CSSProperties;

  /**
   * Add custom inline styles to the language label
   */
  langStyle?: React.CSSProperties;

  /**
   * Add custom CSS class names to the generated code block
   */
  className?: string;

  /**
   * Add custom CSS class names to the language label
   */
  langClassName?: string;

  /**
   * Whether to show the language label
   * @default true
   */
  showLanguage?: boolean;

  /**
   * The HTML element that wraps the generated code block.
   * @default 'div'
   */
  as?: React.ElementType;
}

/**
 * Base ShikiHighlighter component factory.
 * This creates a component that uses the provided hook implementation.
 */
export const createShikiHighlighterComponent = (
  useShikiHighlighterImpl: UseShikiHighlighter
) =>
  forwardRef<HTMLElement, ShikiHighlighterProps>(
    // oxlint-disable-next-line react/display-name -- naming the render function would change the name React DevTools shows for the published component
    (
      {
        language,
        theme,
        addDefaultStyles = true,
        style,
        langStyle,
        className,
        langClassName,
        showLanguage = true,
        children: code,
        as: Element = 'div',
        outputFormat,
        ...options
      },
      ref
    ) => {
      // Kept inside the component so hook-only bundles can tree-shake it
      // together with the component CSS.
      useComponentStyles();

      const displayLanguageId =
        typeof language === 'object'
          ? language.name || null
          : language?.trim() || null;

      const highlightedCode = useShikiHighlighterImpl(
        code,
        language,
        theme,
        {
          ...options,
          outputFormat: resolveOutputFormat(outputFormat),
        }
      );

      return (
        <Element
          ref={ref}
          data-testid="shiki-container"
          data-slot="container"
          className={clsx(
            'rs-root',
            'not-prose',
            addDefaultStyles && 'rs-default-styles',
            className
          )}
          style={style}
        >
          {showLanguage && displayLanguageId ? (
            <span
              data-slot="language-label"
              className={clsx('rs-language-label', langClassName)}
              style={langStyle}
            >
              {displayLanguageId}
            </span>
          ) : null}
          {typeof highlightedCode === 'string' ? (
            <div
              data-slot="content"
              // oxlint-disable-next-line react/no-danger -- outputFormat 'html' renders shiki's escaped HTML by design
              dangerouslySetInnerHTML={{ __html: highlightedCode }}
            />
          ) : (
            highlightedCode
          )}
        </Element>
      );
    }
  );
```

Theme resolution is a small pure function:

```ts
import type { Theme, Themes } from './types';
import type { ThemeRegistrationAny } from 'shiki/core';

export const DEFAULT_THEMES: Themes = {
  light: 'github-light',
  dark: 'github-dark',
};

export type ResolvedTheme =
  | {
      isMulti: true;
      themes: Record<string, Theme>;
      themesToLoad: Theme[];
    }
  | { isMulti: false; theme: Theme; themesToLoad: Theme[] };

const isTextmateTheme = (
  value: Theme | Themes | undefined
): value is ThemeRegistrationAny => {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const hasTokens =
    ('tokenColors' in value && Array.isArray(value.tokenColors)) ||
    ('settings' in value && Array.isArray(value.settings));

  const hasIdentity =
    ('name' in value && typeof value.name === 'string') ||
    ('type' in value && typeof value.type === 'string');

  return hasTokens && hasIdentity;
};

export function resolveTheme(themeInput: Theme | Themes): ResolvedTheme {
  if (
    typeof themeInput !== 'object' ||
    themeInput === null ||
    isTextmateTheme(themeInput)
  ) {
    return {
      isMulti: false,
      theme: themeInput,
      themesToLoad: [themeInput],
    };
  }

  const validEntries = Object.entries(themeInput).filter(
    ([key, value]) =>
      key.trim() !== '' &&
      ((typeof value === 'string' && value.trim() !== '') ||
        isTextmateTheme(value))
  );

  if (validEntries.length === 0) {
    console.warn(
      '[react-shiki] invalid multi-theme config, falling back to defaults'
    );

    return {
      isMulti: true,
      themes: DEFAULT_THEMES,
      themesToLoad: Object.values(DEFAULT_THEMES),
    };
  }

  if (validEntries.length !== Object.keys(themeInput).length) {
    console.warn(
      '[react-shiki] multi-theme config contained invalid entries; they were dropped'
    );
  }

  const themes = Object.fromEntries(validEntries);

  return {
    isMulti: true,
    themes,
    themesToLoad: validEntries.map(([, value]) => value),
  };
}
```

The stylesheet keeps every selector at zero specificity:

```css
/* Unlayered :where() defaults: immune to layered resets, overridden by any user rule. */
:where(.rs-root) {
  position: relative;
}

:where(.rs-root.rs-default-styles pre) {
  overflow: auto;
  border-radius: 0.5rem;
  padding-inline: 1.5rem;
  padding-block: 1.25rem;
}

:where(.rs-root .rs-language-label) {
  position: absolute;
  z-index: 1;
  right: 0.75rem;
  top: 0.5rem;
  font-family: monospace;
  font-size: 0.75rem;
  letter-spacing: -0.05em;
  color: rgba(107, 114, 128, 0.85);
}
```

Call it like this:

```tsx
const highlighted = useShikiHighlighter(code, 'tsx', {
  light: 'github-light',
  dark: 'github-dark',
});
```

On the backend, group the rows before you serialise them:

```python
from collections import defaultdict
from dataclasses import dataclass, field


@dataclass(frozen=True)
class Order:
    id: int
    customer: str
    total: float
    tags: list[str] = field(default_factory=list)


def group_by_customer(orders: list[Order]) -> dict[str, list[Order]]:
    """Group orders by customer, largest order first."""
    groups: dict[str, list[Order]] = defaultdict(list)
    for order in orders:
        groups[order.customer].append(order)
    return {
        name: sorted(items, key=lambda o: o.total, reverse=True)
        for name, items in groups.items()
    }


if __name__ == "__main__":
    sample = [Order(1, "ada", 12.5), Order(2, "bob", 3.0), Order(3, "ada", 99.9)]
    for customer, items in group_by_customer(sample).items():
        print(f"{customer}: {[o.id for o in items]}")
```

The config you want is short:

```json
{
  "compilerOptions": {
    "strict": true,
    "module": "preserve",
    "jsx": "react-jsx",
    "lib": ["es2022", "dom"]
  },
  "include": ["src"]
}
```

Run it in CI too:

```yaml
name: Check

on:
  pull_request:
  push:
    branches: [main]

jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout
        uses: actions/checkout@v7

      - name: Install pnpm
        uses: pnpm/action-setup@v6

      - name: Setup Node.js
        uses: actions/setup-node@v7
        with:
          node-version: 24.21.0
          cache: pnpm

      - name: Install dependencies
        run: pnpm install --frozen-lockfile

      - name: Check
        run: pnpm check

      - name: Validate release plan and changelog
        if: github.event_name == 'pull_request'
        env:
          GITHUB_TOKEN: ${{ github.token }}
        run: |
          if test -n "$(rg --files .changeset -g '*.md' -g '!README.md')"; then
            pnpm changeset version
          fi
```

And the change itself:

```diff
-  const [html, setHtml] = useState('');
+  const html = useMemo(() => render(code), [code]);
```

If you need the transformer, it looks like this:

```ts
import type { ShikiTransformer } from 'shiki/core';

const toLineNumberSet = (lineNumbers: readonly number[]) =>
  new Set(lineNumbers.filter(Number.isInteger));

/**
 * Creates a transformer that enables line numbers display
 * @param startLine - The starting line number (defaults to 1)
 */
export function lineNumbersTransformer(startLine = 1): ShikiTransformer {
  return {
    name: 'react-shiki:line-numbers',
    code(node) {
      this.addClassToHast(node, 'rs-has-line-numbers');

      if (startLine !== 1) {
        const existing = node.properties?.style;
        node.properties = {
          ...node.properties,
          style: [existing, `--line-start: ${startLine}`]
            .filter(Boolean)
            .join('; '),
        };
      }
    },
    line(node) {
      this.addClassToHast(node, 'rs-line-number');

      return node;
    },
  };
}

/**
 * Creates a transformer that marks selected displayed line numbers.
 * @param lineNumbers - Displayed line numbers to highlight
 * @param startLine - The starting line number (defaults to 1)
 */
export function highlightedLinesTransformer(
  lineNumbers: readonly number[],
  startLine = 1
): ShikiTransformer {
  const highlightedLines = toLineNumberSet(lineNumbers);

  return {
    name: 'react-shiki:highlight-lines',
    code(node) {
      this.addClassToHast(node, 'rs-has-highlighted-lines');
    },
    line(node, line) {
      const displayedLine = startLine + line - 1;

      if (highlightedLines.has(displayedLine)) {
        this.addClassToHast(node, 'rs-highlighted-line');
      }

      return node;
    },
  };
}
```

Check the numbers with a query:

```sql
SELECT customer, COUNT(*) AS orders, SUM(total) AS revenue
FROM orders
WHERE created_at >= NOW() - INTERVAL '30 days'
GROUP BY customer
HAVING SUM(total) > 100
ORDER BY revenue DESC;
```

Then commit it:

```bash
git switch -c faster-code
git commit -am "Render from tokens"
git push -u origin faster-code
```
