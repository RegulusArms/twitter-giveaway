// Runs in the page's own JS world. Twitter's web app fetches replies, reposts,
// likes, quotes and followers as GraphQL JSON; we pass a copy of those
// responses to the extension's content script. Nothing is sent anywhere else.
(() => {
  if (window.__gwHooked) return;
  window.__gwHooked = true;

  const RE = /\/i\/api\/graphql\/[^/]+\/(TweetDetail|Retweeters|Favoriters|SearchTimeline|Followers|BlueVerifiedFollowers|UserByScreenName)(?:\?|$)/;

  const emit = (url, body, text) => {
    const m = RE.exec(url);
    if (!m || !text) return;
    try {
      window.postMessage(
        { __gw: true, op: m[1], url: String(url), body: typeof body === 'string' ? body : null, data: JSON.parse(text) },
        location.origin
      );
    } catch (_) { /* not JSON */ }
  };

  const origFetch = window.fetch;
  window.fetch = function (input, init) {
    const p = origFetch.apply(this, arguments);
    try {
      const url = typeof input === 'string' ? input : input && input.url;
      if (url && RE.test(url)) {
        p.then((res) => res.clone().text().then((t) => emit(url, init && init.body, t))).catch(() => {});
      }
    } catch (_) {}
    return p;
  };

  const open = XMLHttpRequest.prototype.open;
  const send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__gwUrl = String(url);
    return open.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function (body) {
    const url = this.__gwUrl;
    if (url && RE.test(url)) {
      this.addEventListener('load', () => {
        try {
          let t = null;
          if (this.responseType === '' || this.responseType === 'text') t = this.responseText;
          else if (this.responseType === 'json') t = JSON.stringify(this.response);
          emit(url, body, t);
        } catch (_) {}
      });
    }
    return send.apply(this, arguments);
  };
})();
