import type { Awaitable, RegexEngine } from 'shiki/core';
import type { EngineName } from './types';

const engines = new Map<EngineName, Promise<RegexEngine>>();

// Dynamic imports keep unused engines out of the loaded graph: naming an
// engine loads only that engine, and 'javascript' never fetches the wasm.
const loaders: Record<EngineName, () => Promise<RegexEngine>> = {
  javascript: async () => {
    const { createJavaScriptRegexEngine } =
      await import('shiki/engine/javascript');

    return createJavaScriptRegexEngine({ forgiving: true });
  },
  oniguruma: async () => {
    const { createOnigurumaEngine } =
      await import('shiki/engine/oniguruma');

    return await createOnigurumaEngine(import('shiki/wasm'));
  },
};

/**
 * Resolves a named engine to a lazily created, cached instance.
 * Omitting the engine selects JavaScript. Custom instances pass through.
 *
 * The cache makes named engines referentially stable across renders and
 * call sites, unlike inline `createJavaScriptRegexEngine()` calls.
 */
export const resolveEngine = (
  engine: EngineName | Awaitable<RegexEngine> = 'javascript'
): Awaitable<RegexEngine> => {
  if (typeof engine !== 'string') {
    return engine;
  }

  if (!Object.hasOwn(loaders, engine)) {
    throw new Error(
      `[react-shiki] unknown engine '${engine}', expected 'javascript' or 'oniguruma'`
    );
  }

  const cached = engines.get(engine);

  if (cached) {
    return cached;
  }

  const instance = loaders[engine]();
  // Evict rejected loads (e.g. transient wasm fetch failure) so the
  // next highlight retries instead of reusing the cached rejection.
  instance.catch(() => engines.delete(engine));
  engines.set(engine, instance);

  return instance;
};
