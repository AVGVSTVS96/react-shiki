import type { HighlighterCore } from 'shiki';

/**
 * Validates that a highlighter is provided for the core bundle.
 * The core bundle requires users to provide their own highlighter instance.
 */
export function validateCoreHighlighter(
  highlighter: HighlighterCore | undefined
): HighlighterCore {
  if (!highlighter) {
    throw new Error(
      'react-shiki/core requires a custom highlighter. ' +
        'Import createHighlighterCore from react-shiki/core or use the full react-shiki bundle.'
    );
  }

  return highlighter;
}
