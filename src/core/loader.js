const cache = new Map();

/**
 * Import `<base><name>.js`, once per URL. `base` resolves against the page,
 * so `components/` on /demo/ loads /demo/components/<name>.js.
 */
export function load(name, base = 'components/') {
  if (!/^[a-z][\w-]*$/i.test(name)) {
    return Promise.reject(new Error(`[glyph] invalid data-c "${name}"; use letters, digits, - and _`));
  }
  const url = new URL(`${name}.js`, new URL(base, document.baseURI)).href;
  if (!cache.has(url)) {
    cache.set(url, import(url).catch(err => {
      cache.delete(url);
      throw new Error(`[glyph] ${name}: could not load ${url}`, { cause: err });
    }));
  }
  return cache.get(url);
}
