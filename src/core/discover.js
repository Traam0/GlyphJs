import { load } from './loader.js';
import { mount, unmount, replayDom } from './scope.js';
import { capture, hooks, drop } from './replay.js';
import { report } from './state.js';

const PENDING = 1, LOADING = 2, MOUNTED = 3;
const status = new WeakMap();

/**
 * Find `data-c` scopes, load each by its `data-load` strategy, and follow the
 * DOM for added and removed scopes. Strategies: visible (default), eager,
 * idle, interaction (only when an early event is captured).
 */
export function discover(doc, opts = {}) {
  const ctl = new AbortController();
  const viewport = typeof IntersectionObserver === 'function'
    ? new IntersectionObserver(entries => entries.forEach(e => e.isIntersecting && activate(e.target)), { rootMargin: opts.margin ?? '200px' })
    : null;
  const idle = globalThis.requestIdleCallback ?? (fn => setTimeout(fn, 1));

  function activate(el) {
    if (status.get(el) !== PENDING) return;
    status.set(el, LOADING);
    viewport?.unobserve(el);
    load(el.dataset.c, opts.base).then(
      mod => {
        if (status.get(el) !== LOADING || !el.isConnected) return;
        status.set(el, MOUNTED);
        if (!mount(el, mod)) status.delete(el);
      },
      err => { status.delete(el); report(err); },
    );
  }

  function plan(el) {
    if (status.has(el)) return;
    status.set(el, PENDING);
    const how = el.dataset.load ?? opts.load ?? 'visible';
    if (how === 'eager' || (how === 'visible' && !viewport)) activate(el);
    else if (how === 'idle') idle(() => activate(el));
    else if (how === 'visible') viewport.observe(el);
  }

  const scan = n => {
    if (n.nodeType !== 1) return;
    if (n.hasAttribute('data-c')) plan(n);
    n.querySelectorAll('[data-c]').forEach(plan);
  };

  const gone = n => {
    if (n.nodeType !== 1) return;
    for (const el of [n, ...n.querySelectorAll('[data-c]')]) {
      if (el.isConnected || !el.hasAttribute('data-c')) continue;
      unmount(el);
      viewport?.unobserve(el);
      drop(el);
      status.delete(el);
    }
  };

  const pendingFor = t => {
    const out = [];
    for (let el = t?.closest?.('[data-c]'); el; el = el.parentElement?.closest('[data-c]')) {
      const s = status.get(el);
      if (s === PENDING || s === LOADING) out.push(el);
    }
    return out;
  };

  hooks.wake = activate;
  capture(doc, opts.replay ?? ['click', 'input', 'change', 'submit', 'keydown'], pendingFor, replayDom, ctl.signal);
  scan(doc.body);
  const mo = new MutationObserver(records => {
    for (const r of records) {
      r.addedNodes.forEach(scan);
      r.removedNodes.forEach(n => queueMicrotask(() => gone(n)));
    }
  });
  mo.observe(doc.body, { childList: true, subtree: true });

  return () => {
    ctl.abort();
    mo.disconnect();
    viewport?.disconnect();
  };
}
