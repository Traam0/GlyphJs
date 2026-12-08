/**
 * Task runner for one scope. Concurrency per key:
 *   latest   (default) abort the running one, start the new one
 *   drop     ignore new runs while one is running
 *   queue    run one after another
 *   parallel run all at once
 * Every run gets its own AbortSignal, aborted when the run is superseded,
 * when `scopeSignal` aborts, or when the run settles.
 *
 * Rate limits, per key:
 *   debounce ms  start once no new event arrived for `ms`, with the last event
 *   throttle ms  start on the first event, ignore the rest for `ms`
 * `env` supplies `setTimeout`, `clearTimeout` and `performance.now` (injectable
 * for tests); `name` is the component name used in errors.
 */
export function createRunner(scopeSignal, makeIo, onError, stats = { tasks: 0 }, env = globalThis, name = 'component') {
  const slots = new Map();
  const now = () => env.performance?.now() ?? Date.now();

  const limitOf = (def, key, field) => {
    const ms = def[field];
    if (ms !== undefined && !(typeof ms === 'number' && Number.isFinite(ms) && ms > 0)) {
      throw new Error(`[glyph] ${name}: task "${key}" ${field} must be a positive number of milliseconds`);
    }
    return ms;
  };

  const limits = (def, key) => {
    const debounce = limitOf(def, key, 'debounce');
    const throttle = limitOf(def, key, 'throttle');
    if (debounce !== undefined && throttle !== undefined) {
      throw new Error(`[glyph] ${name}: task "${key}" cannot have both debounce and throttle`);
    }
    return { debounce, throttle };
  };

  const slotOf = key => {
    if (!slots.has(key)) {
      const slot = { active: new Set(), tail: Promise.resolve(), timer: undefined, until: undefined };
      scopeSignal.addEventListener('abort', () => env.clearTimeout(slot.timer), { once: true });
      slots.set(key, slot);
    }
    return slots.get(key);
  };

  const launch = (slot, key, mode, run, state, ev) => {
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

  return (key, def, state, ev) => {
    const task = typeof def === 'function' ? { run: def } : def;
    const { mode = 'latest', run } = task;
    const { debounce, throttle } = limits(task, key);
    if (scopeSignal.aborted) return undefined;
    const slot = slotOf(key);

    if (debounce !== undefined) {
      env.clearTimeout(slot.timer);
      slot.timer = env.setTimeout(() => {
        slot.timer = undefined;
        launch(slot, key, mode, run, state, ev);
      }, debounce);
      return undefined;
    }
    if (throttle !== undefined) {
      const t = now();
      if (slot.until !== undefined && t < slot.until) return undefined;
      slot.until = t + throttle;
    }
    return launch(slot, key, mode, run, state, ev);
  };
}
