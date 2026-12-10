// When the wheel runs as a normal web page (http://localhost:8787), it has no
// chrome.storage. This stands in for it, talking to the extension through
// src/bridge.js (a content script that only runs on that page). On the
// extension's own wheel page it does nothing.
(() => {
  'use strict';
  if (window.chrome && chrome.storage && chrome.storage.local) return;
  const ORIGIN = location.origin;
  let seq = 0;
  const waiting = new Map();
  const listeners = [];
  let connected = false;

  window.addEventListener('message', (ev) => {
    const d = ev.data;
    if (ev.source !== window || ev.origin !== ORIGIN || !d || d.__gwExt !== 1) return;
    connected = true;
    if (d.changes) { for (const fn of listeners) { try { fn(d.changes, d.area); } catch (e) { console.error(e); } } return; }
    const w = waiting.get(d.id);
    if (!w) return;
    waiting.delete(d.id);
    if (d.error) w.reject(new Error(d.error)); else w.resolve(d.result);
  });

  const call = (op, area, arg) => new Promise((resolve, reject) => {
    const id = ++seq;
    waiting.set(id, { resolve, reject });
    window.postMessage({ __gwPage: 1, id, op, area, arg }, ORIGIN);
  });
  const area = (name) => ({
    get: (keys) => call('get', name, keys),
    set: (items) => call('set', name, items),
    remove: (keys) => call('remove', name, keys),
  });

  window.chrome = window.chrome || {};
  chrome.storage = { local: area('local'), sync: area('sync'), onChanged: { addListener: (fn) => listeners.push(fn) } };

  // No extension answering? Say so instead of showing an empty wheel.
  call('ping');
  setTimeout(() => {
    if (connected) return;
    const show = () => document.body.insertAdjacentHTML('beforeend',
      '<div style="position:fixed;left:50%;top:12px;transform:translateX(-50%);z-index:99;background:#5c1a1a;color:#fff;padding:10px 16px;border-radius:12px;font:600 14px sans-serif">' +
      'Can’t reach the Giveaway Picker extension. Make sure it’s installed and enabled, then reload this page.</div>');
    if (document.body) show(); else addEventListener('DOMContentLoaded', show);
  }, 2000);
})();
