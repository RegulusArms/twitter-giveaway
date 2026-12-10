// Content script for the wheel web page (http://localhost:8787 only): passes
// the giveaway's storage between that page and the extension. Only the
// extension's own gw_* keys are reachable.
(() => {
  'use strict';
  const ORIGIN = location.origin;
  const ok = (k) => typeof k === 'string' && k.startsWith('gw_');
  const keysOf = (arg) => [].concat(arg ?? []).filter(ok);
  const reply = (msg) => window.postMessage({ __gwExt: 1, ...msg }, ORIGIN);

  window.addEventListener('message', async (ev) => {
    const d = ev.data;
    if (ev.source !== window || ev.origin !== ORIGIN || !d || d.__gwPage !== 1) return;
    try {
      if (d.op === 'ping') return reply({ id: d.id, result: true });
      const store = d.area === 'sync' ? chrome.storage.sync : chrome.storage.local;
      let result;
      if (d.op === 'get') result = await store.get(keysOf(d.arg));
      else if (d.op === 'set') {
        const items = {};
        for (const [k, v] of Object.entries(d.arg || {})) if (ok(k)) items[k] = v;
        await store.set(items);
      } else if (d.op === 'remove') await store.remove(keysOf(d.arg));
      else throw new Error('unknown op');
      reply({ id: d.id, result });
    } catch (e) {
      reply({ id: d.id, error: String((e && e.message) || e) });
    }
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    const out = {};
    for (const [k, v] of Object.entries(changes)) if (ok(k)) out[k] = v;
    if (Object.keys(out).length) reply({ changes: out, area });
  });
})();
