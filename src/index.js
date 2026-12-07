import { discover } from './core/discover.js';
import { scopes } from './core/dispatch.js';
import { unmount } from './core/scope.js';
import { stats } from './core/render.js';

export * from './helpers.js';

/**
 * Start GlyphJs on the page.
 * @param {import('./index.js').StartOptions} [options]
 * @returns {{ stop(): void, stats: { views: Record<string, number>, tasks: number } }}
 */
export function start(options = {}) {
  const off = discover(document, options);
  return {
    stats,
    stop() {
      off();
      [...scopes.keys()].forEach(unmount);
    },
  };
}
