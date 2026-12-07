/**
 * Task runner for one scope. Concurrency per key:
 *   latest   (default) abort the running one, start the new one
 *   drop     ignore new runs while one is running
 *   queue    run one after another
 *   parallel run all at once
 * Every run gets its own AbortSignal, aborted when the run is superseded,
 * when `scopeSignal` aborts, or when the run settles.
 */
export function createRunner(scopeSignal, makeIo, onError, stats = { tasks: 0 }) {
  const slots = new Map();

  return (key, def, state, ev) => {
    const { mode = 'latest', run } = typeof def === 'function' ? { run: def } : def;
    if (!slots.has(key)) slots.set(key, { active: new Set(), tail: Promise.resolve() });
    const slot = slots.get(key);
    if (mode === 'drop' && slot.active.size) return undefined;
    if (mode === 'latest') slot.active.forEach(c => c.abort());

    const go = () => {
      if (scopeSignal.aborted) return undefined;
      const ctl = new AbortController();
      const stop = () => ctl.abort();
      scopeSignal.addEventListener('abort', stop, { once: true });
      slot.active.add(ctl);
      stats.tasks++;
      return new Promise(resolve => resolve(run(state, ev, makeIo(ctl.signal))))
        .catch(err => { if (!ctl.signal.aborted) onError(err, key); })
        .finally(() => {
          stats.tasks--;
          slot.active.delete(ctl);
          scopeSignal.removeEventListener('abort', stop);
          ctl.abort();
        });
    };
    return mode === 'queue' ? (slot.tail = slot.tail.then(go)) : go();
  };
}
