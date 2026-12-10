// Giveaway Picker (Twitter tab): captures entrants from Twitter's own data,
// auto-scrolls engagement lists, and opens the rules & wheel tab.
(() => {
  'use strict';
  const GW = globalThis.GW;
  if (!GW || GW.contentLoaded) return;
  GW.contentLoaded = true;

  const K = GW.KEYS;
  const local = chrome.storage.local;
  const sync = chrome.storage.sync;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (sel, el = document) => el.querySelector(sel);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n) => (n == null ? '–' : Number(n).toLocaleString());
  const safe = (fn) => { try { return fn(); } catch (_) { return undefined; } };

  // ---------------------------------------------------------------- state
  let S = GW.blankSession();
  let settings = GW.withDefaults({});
  let past = {};
  let W = { tweetId: null, winners: [] }; // written by the wheel tab
  const buffer = []; // recent raw payloads, replayed when a giveaway starts
  const lastOp = {};
  let busy = null; // { kind, stop }
  let statusMsg = '';

  const myId = () => (document.cookie.match(/twid=[^;]*?u(?:%3D|=)(\d+)/) || [])[1] || null;
  const myHandle = () => {
    const a = $('a[data-testid="AppTabBar_Profile_Link"]');
    return a ? (a.getAttribute('href') || '').replace(/^\//, '').split('/')[0] || null : null;
  };
  const urlTweet = () => {
    const m = location.pathname.match(/^\/([A-Za-z0-9_]{1,15})\/status\/(\d+)/);
    return m && m[1] !== 'i' ? { handle: m[1], id: m[2] } : null;
  };
  const tweetPath = () => `/${S.authorHandle}/status/${S.tweetId}`;
  const winners = () => (W.tweetId === S.tweetId ? W.winners || [] : []);

  // ---------------------------------------------------------------- capture
  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || e.data.__gw !== true) return;
    buffer.push(e.data);
    if (buffer.length > 40) buffer.shift();
    ingest(e.data);
  });

  function mergeUser(u) {
    if (!u) return;
    const prev = S.users.get(u.id);
    if (!prev) return void S.users.set(u.id, { ...u });
    for (const k in u) if (u[k] !== null && u[k] !== undefined) prev[k] = u[k];
  }

  function ingest(m) {
    lastOp[m.op] = Date.now();
    const parsed = () => safe(() => GW.extract(m.data)) || { tweets: [], users: [] };
    if (!S.tweetId) return;
    const vars = GW.parseVars(m.url, m.body);
    const { tweets, users } = parsed();
    let changed = false;
    const addTo = (set, list) => {
      for (const u of list) {
        mergeUser(u);
        if (!set.has(u.id)) { set.add(u.id); changed = true; }
      }
    };
    switch (m.op) {
      case 'TweetDetail':
        changed = ingestThread(tweets);
        break;
      case 'Retweeters':
        if (String(vars.tweetId) === S.tweetId) addTo(S.reposts, users);
        break;
      case 'Favoriters':
        if (String(vars.tweetId) === S.tweetId) addTo(S.likes, users);
        break;
      case 'SearchTimeline':
        for (const t of tweets) {
          if (t.quotedId !== S.tweetId) continue;
          const arr = S.quotes.get(t.userId) || [];
          if (arr.some((x) => x.id === t.id)) continue;
          mergeUser(t.user);
          arr.push({ id: t.id, text: t.text, mentions: t.mentions, createdAt: t.createdAt });
          S.quotes.set(t.userId, arr);
          changed = true;
        }
        break;
      case 'Followers':
      case 'BlueVerifiedFollowers':
        if (myId() && String(vars.userId) === myId()) addTo(S.followers, users);
        break;
      case 'UserByScreenName':
        for (const u of users) if (S.users.has(u.id)) { mergeUser(u); changed = true; }
        break;
    }
    if (changed) { save(); scheduleRender(); }
  }

  function ingestThread(tweets) {
    let changed = false;
    const tgt = tweets.find((t) => t.id === S.tweetId);
    if (tgt) {
      S.target = { text: tgt.text, counts: tgt.counts, createdAt: tgt.createdAt };
      S.authorId = tgt.userId;
      S.authorHandle = tgt.user.handle;
      mergeUser(tgt.user);
      changed = true;
    }
    // Replies to the post, plus replies to those replies we have seen.
    let grew = true;
    while (grew) {
      grew = false;
      for (const t of tweets) {
        if (t.id === S.tweetId || S.replyIds.has(t.id) || !t.inReplyTo) continue;
        if (t.inReplyTo !== S.tweetId && !S.replyIds.has(t.inReplyTo)) continue;
        S.replyIds.add(t.id);
        mergeUser(t.user);
        const arr = S.replies.get(t.userId) || [];
        arr.push({ id: t.id, text: t.text, mentions: t.mentions, direct: t.inReplyTo === S.tweetId, createdAt: t.createdAt });
        S.replies.set(t.userId, arr);
        grew = changed = true;
      }
    }
    return changed;
  }

  // ---------------------------------------------------------------- persistence
  let saveTimer;
  function flush() {
    clearTimeout(saveTimer);
    S.myId = myId() || S.myId;
    S.myHandle = myHandle() || S.myHandle;
    return safe(() => local.set({ [K.session]: GW.serializeSession(S) }));
  }
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, 700);
  }
  async function load() {
    const [l, s] = await Promise.all([local.get([K.session, K.past, K.winners]), sync.get(K.settings)]);
    settings = GW.withDefaults(s[K.settings]);
    past = l[K.past] || {};
    W = l[K.winners] || W;
    if (l[K.session]) S = GW.hydrateSession(l[K.session]);
  }

  const evaluate = () => GW.evaluate(S, settings, {
    authorId: S.authorId, myId: myId(), authorHandle: S.authorHandle, pastIds: GW.pastIdsExcept(past, S.tweetId), now: Date.now(),
  });

  // ---------------------------------------------------------------- navigation & scrolling
  const SOURCES = {
    reply: { label: 'Replies', op: 'TweetDetail', path: () => tweetPath(), n: () => S.replies.size, of: () => S.target?.counts?.reply },
    repost: { label: 'Reposts', op: 'Retweeters', path: () => tweetPath() + '/retweets', n: () => S.reposts.size, of: () => S.target?.counts?.retweet },
    like: { label: 'Likes', op: 'Favoriters', path: () => tweetPath() + '/likes', n: () => S.likes.size, of: () => S.target?.counts?.like },
    quote: { label: 'Quotes', op: 'SearchTimeline', path: () => tweetPath() + '/quotes', n: () => S.quotes.size, of: () => S.target?.counts?.quote },
    followers: { label: 'Your followers', op: 'Followers', path: () => `/${myHandle()}/followers`, n: () => S.followers.size },
    profile: { op: 'UserByScreenName' },
  };

  const samePath = (p) => location.pathname.replace(/\/$/, '').toLowerCase() === p.replace(/\/$/, '').toLowerCase();

  async function waitFor(fn, ms, step = 200) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const v = safe(fn);
      if (v) return v;
      await sleep(step);
    }
    return null;
  }

  function routeReady(kind, since) {
    const col = $('[data-testid="primaryColumn"]');
    if (!col) return false;
    if (SOURCES[kind] && lastOp[SOURCES[kind].op] > since) return true;
    if (Date.now() - since < 1200) return false; // let the old page go away first
    if (kind === 'reply') return !!col.querySelector(`article a[href*="/status/${S.tweetId}"]`);
    if (kind === 'profile') return !!col.querySelector('[data-testid="UserName"]');
    return !!col.querySelector('[data-testid="UserCell"], [data-testid="emptyState"], article[data-testid="tweet"]');
  }

  // In-app navigation (keeps the panel and its state). Falls back to a full
  // page load, resuming the scan afterwards, if the app does not respond.
  async function goto(path, kind, resumeQueue) {
    if (samePath(path)) return true;
    const since = Date.now();
    history.pushState({}, '', path);
    window.dispatchEvent(new PopStateEvent('popstate', { state: {} }));
    if (await waitFor(() => samePath(path) && routeReady(kind, since), 7000)) return true;
    if (!resumeQueue) return false;
    await local.set({ [K.pending]: { queue: resumeQueue, tweetId: S.tweetId, at: Date.now() } });
    location.assign(path);
    await sleep(60000);
    return false;
  }

  const EXPAND = /^(show more replies|show additional replies.*|show probable spam|retry)$/i;
  function clickExpanders() {
    const col = $('[data-testid="primaryColumn"]');
    if (!col) return;
    for (const el of col.querySelectorAll('[role="button"], button')) {
      const t = (el.textContent || '').trim();
      if (t.length < 60 && EXPAND.test(t)) el.click();
    }
  }

  async function autoScroll(kind) {
    const src = SOURCES[kind];
    let idle = 0, last = -1, lastH = 0;
    while (busy && !busy.stop && idle < 7) {
      clickExpanders();
      window.scrollTo(0, document.documentElement.scrollHeight);
      await sleep(1000 + Math.random() * 700);
      const c = src.n() + (kind === 'reply' ? S.replyIds.size : 0);
      const h = document.documentElement.scrollHeight;
      const atBottom = window.innerHeight + window.scrollY >= h - 80;
      idle = c === last && h === lastH && atBottom ? idle + 1 : 0;
      last = c; lastH = h;
      setStatus(`Scanning ${src.label.toLowerCase()}… ${fmt(src.n())} found`);
    }
  }

  async function runScan(queue) {
    if (busy || !S.tweetId) return;
    if (queue.includes('followers') && !myHandle()) return setStatus("Couldn't find your profile link.");
    busy = { kind: 'scan', stop: false };
    render();
    try {
      for (let i = 0; i < queue.length && !busy.stop; i++) {
        const kind = queue[i];
        setStatus(`Opening ${SOURCES[kind].label.toLowerCase()}…`);
        const since = Date.now();
        await goto(SOURCES[kind].path(), kind, queue.slice(i));
        await waitFor(() => routeReady(kind, since - 60000), 10000);
        window.scrollTo(0, 0);
        await sleep(1200);
        await autoScroll(kind);
      }
      const stopped = busy.stop;
      if (!samePath(tweetPath())) await goto(tweetPath(), 'reply');
      setStatus(stopped ? 'Stopped.' : 'Scan finished.');
    } finally {
      busy = null;
      flush();
      render();
    }
  }

  // ---------------------------------------------------------------- CSV
  function exportCsv() {
    const ev = evaluate();
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = [['handle', 'name', 'eligible', 'reason', 'tickets', 'actions', 'followers', 'location', 'account_created', 'follows_you', 'reply_text']];
    for (const e of ev.all) {
      const u = e.user;
      rows.push([
        '@' + u.handle, u.name, e.reason ? 'no' : 'yes', e.reason ? GW.REASONS[e.reason] : '', e.tickets,
        Object.keys(e.did).join(' '), u.followers, u.location,
        u.createdAt ? new Date(u.createdAt).toISOString().slice(0, 10) : '',
        S.followers.has(u.id) || u.followsYou === true ? 'yes' : u.followsYou === false ? 'no' : 'unknown',
        (e.texts[0] && e.texts[0].text) || '',
      ]);
    }
    const blob = new Blob([rows.map((r) => r.map(q).join(',')).join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `giveaway-${S.tweetId}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  // ---------------------------------------------------------------- UI
  let host = null, root = null;
  const ui = (sel) => root && root.querySelector(sel);

  const TEMPLATE = `
<div class="panel">
  <header><div class="title">🎁 Giveaway Picker</div>
    <button class="icon" data-act="min" title="Minimize">–</button>
    <button class="icon" data-act="close" title="Close">✕</button></header>
  <div class="body">
    <section id="target"></section>
    <section><h3>1 · Collect entries</h3><div id="sources"></div><div class="status" id="status"></div></section>
    <section><h3>2 · Rules &amp; draw</h3><div id="elig"></div>
      <button class="primary wide" data-act="wheel">🎡 Open rules &amp; draw wheel</button>
      <div class="hint">Opens in a new tab. Collect everything first: the wheel uses the entries it has and doesn't go back to Twitter during the draw.</div>
      <div id="winners"></div>
    </section>
    <footer><button data-act="csv">Export CSV</button><button data-act="copy">Copy winners</button><div class="grow"></div><button class="danger" data-act="reset">Reset</button></footer>
  </div>
</div>`;

  function ensureUI() {
    if (host) return;
    host = document.createElement('div');
    host.id = 'gw-giveaway-host';
    host.style.cssText = 'position:fixed;top:12px;right:12px;z-index:2147483646;';
    root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${GW.CSS}</style>${TEMPLATE}`;
    document.documentElement.appendChild(host);
    root.addEventListener('click', onClick);

    const header = ui('header');
    header.addEventListener('mousedown', (e) => {
      if (e.target.closest('button')) return;
      const r = host.getBoundingClientRect();
      const dx = e.clientX - r.left, dy = e.clientY - r.top;
      const move = (ev) => {
        host.style.left = Math.max(0, Math.min(innerWidth - 80, ev.clientX - dx)) + 'px';
        host.style.top = Math.max(0, Math.min(innerHeight - 40, ev.clientY - dy)) + 'px';
        host.style.right = 'auto';
      };
      const up = () => { removeEventListener('mousemove', move); removeEventListener('mouseup', up); };
      addEventListener('mousemove', move);
      addEventListener('mouseup', up);
      e.preventDefault();
    });

    let lastPath = location.pathname;
    setInterval(() => {
      if (location.pathname !== lastPath) { lastPath = location.pathname; renderTarget(); }
    }, 800);
  }

  async function onClick(e) {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'close') return closePanel();
    if (act === 'min') return ui('.panel').classList.toggle('min');
    if (act === 'start') {
      const t = urlTweet();
      if (!t) return;
      if (S.tweetId && S.tweetId !== t.id && (S.replies.size || S.reposts.size || S.likes.size) &&
          !confirm('Start a new giveaway on this post? Entries collected for the previous post will be cleared.')) return;
      S = GW.blankSession();
      S.tweetId = t.id;
      S.authorHandle = t.handle;
      for (const m of buffer) ingest(m);
      W = { tweetId: t.id, winners: [], rerolled: [] };
      await local.set({ [K.winners]: W });
      setStatus('Giveaway post set. Scan to collect entries.');
      flush();
      return render();
    }
    if (act === 'scan') return runScan([b.dataset.kind]);
    if (act === 'scanAll') {
      const q = ['reply', 'repost', 'like', 'quote'].filter((k) => settings.actions[k] !== 'off');
      return runScan(q.length ? q : ['reply']);
    }
    if (act === 'stop') { if (busy) busy.stop = true; return; }
    if (act === 'wheel') {
      await flush();
      const r = await chrome.runtime.sendMessage({ type: 'gw-open-wheel' }).catch(() => null);
      return setStatus(r && r.ok ? '' : 'Could not open the wheel. Reload this page and try again.');
    }
    if (act === 'csv') return exportCsv();
    if (act === 'copy') {
      const ws = winners();
      if (!ws.length) return setStatus('No winners yet.');
      const txt = `🎉 Congratulations ${ws.map((w) => '@' + w.handle).join(', ')}! You won the giveaway. Check your DMs!`;
      await navigator.clipboard.writeText(txt).catch(() => {});
      return setStatus('Copied announcement text.');
    }
    if (act === 'reset') {
      if (!confirm('Clear all collected entries and winners for this giveaway?')) return;
      S = GW.blankSession();
      W = { tweetId: null, winners: [] };
      await local.remove([K.session, K.winners]);
      setStatus('');
      return render();
    }
  }

  function setStatus(msg) {
    statusMsg = msg;
    const el = ui('#status');
    if (el) el.textContent = msg;
  }

  let renderTimer;
  function scheduleRender() {
    if (!host || renderTimer) return;
    renderTimer = setTimeout(() => { renderTimer = null; render(); }, 250);
  }

  function renderTarget() {
    const box = ui('#target');
    if (!box) return;
    const here = urlTweet();
    if (!S.tweetId) {
      box.innerHTML = here
        ? `<div class="row"><div class="grow">Run a giveaway on <b>this post</b>?</div><button class="primary" data-act="start">Use this post</button></div>`
        : `<div class="muted">Open one of your posts (click its timestamp so the post is on its own page), then press <b>Use this post</b>.</div>`;
      return;
    }
    const other = here && here.id !== S.tweetId;
    const t = S.target;
    box.innerHTML = `
      <div class="target"><div class="grow">
        <div><a href="${esc(tweetPath())}">@${esc(S.authorHandle)} · post ${esc(S.tweetId.slice(-6))}</a></div>
        <div class="txt">${t ? esc(t.text) : '<span class="muted">Loading post details…</span>'}</div>
      </div>${other ? '<button data-act="start" title="Start a new giveaway on the post that is open now">Use this post</button>' : ''}</div>
      ${S.authorId && myId() && S.authorId !== myId() ? '<div class="small warn" style="margin-top:6px">This isn\'t your post. Likes are only visible on your own posts.</div>' : ''}`;
  }

  function renderSources() {
    const box = ui('#sources');
    if (!box) return;
    const dis = !S.tweetId || !!busy;
    const kinds = ['reply', 'repost', 'like', 'quote'];
    if (settings.mustFollow) kinds.push('followers');
    box.innerHTML = kinds.map((k) => {
      const s = SOURCES[k];
      const off = k !== 'followers' && settings.actions[k] === 'off';
      const of = s.of && s.of();
      return `<div class="src${off ? ' off' : ''}"><div class="name">${s.label}</div>
        <div class="n">${fmt(s.n())}${k === 'followers' ? '' : ' people'}${of != null ? ` / ~${fmt(of)}` : ''}</div>
        <button data-act="scan" data-kind="${k}" ${dis ? 'disabled' : ''}>Scan</button></div>`;
    }).join('') + `<div class="row end" style="margin-top:6px">${
      busy && busy.kind === 'scan' ? '<button data-act="stop">Stop</button>' : `<button class="primary" data-act="scanAll" ${dis ? 'disabled' : ''}>Scan all entry types</button>`
    }</div>` + (settings.mustFollow ? '<div class="hint">Scan your followers for exact "must follow" results (slow for big accounts). Otherwise only what Twitter reports is known.</div>' : '');
  }

  function renderElig() {
    const box = ui('#elig');
    if (!box) return;
    if (!S.tweetId) { box.innerHTML = '<div class="muted">No giveaway post yet.</div>'; }
    else {
      const ev = evaluate();
      box.innerHTML = `<div class="stats"><div class="big">${fmt(ev.entrants.length)}</div><div class="muted">eligible of ${fmt(ev.total)} entrants with current rules</div></div>`;
    }
    const wb = ui('[data-act="wheel"]');
    if (wb) wb.disabled = !S.tweetId;
  }

  function renderWinners() {
    const box = ui('#winners');
    if (!box) return;
    box.innerHTML = winners().map((w) => {
      const img = /^https:\/\/(pbs|abs)\.twimg\.com\//.test(w.avatar || '') ? `<img src="${esc(w.avatar)}" alt="">` : '<div class="ph"></div>';
      return `<div class="winner">${img}<div class="meta">
        <div class="h"><a href="/${esc(w.handle)}" target="_blank" rel="noopener">@${esc(w.handle)}</a> <span class="muted" style="font-weight:400">${esc(w.name)}</span></div>
        <div class="d">${fmt(w.followers)} followers${w.location ? ' · ' + esc(w.location) : ''}</div>
        ${w.unverified ? '<div class="small warn">Follow not confirmed</div>' : ''}
      </div></div>`;
    }).join('');
  }

  function render() {
    if (!host) return;
    renderTarget();
    renderSources();
    renderElig();
    renderWinners();
    setStatus(statusMsg);
    for (const b of root.querySelectorAll('footer button')) b.disabled = !!busy;
  }

  function openPanel() {
    if (!document.documentElement) return;
    ensureUI();
    host.style.display = '';
    safe(() => local.set({ [K.ui]: { open: true } }));
    render();
  }
  function closePanel() {
    if (host) host.style.display = 'none';
    safe(() => local.set({ [K.ui]: { open: false } }));
  }

  chrome.runtime.onMessage.addListener((msg, _s, reply) => {
    if (!msg) return;
    if (msg.type === 'gw-toggle') {
      if (host && host.style.display !== 'none') closePanel();
      else openPanel();
      reply({ ok: true });
    }
  });

  chrome.storage.onChanged.addListener((ch, area) => {
    if (area === 'sync' && ch[K.settings]) {
      settings = GW.withDefaults(ch[K.settings].newValue);
      scheduleRender();
    }
    if (area === 'local') {
      if (ch[K.winners]) { W = ch[K.winners].newValue || { tweetId: null, winners: [] }; scheduleRender(); }
      if (ch[K.past]) { past = ch[K.past].newValue || {}; scheduleRender(); }
    }
  });

  // ---------------------------------------------------------------- boot
  (async () => {
    await load();
    if (document.readyState === 'loading') await new Promise((r) => document.addEventListener('DOMContentLoaded', r, { once: true }));
    const d = await local.get([K.ui, K.pending]);
    const p = d[K.pending];
    if (p) await local.remove(K.pending);
    if ((d[K.ui] && d[K.ui].open) || p) openPanel();
    if (p && Date.now() - p.at < 90000 && p.tweetId === S.tweetId) runScan(p.queue);
  })();
})();
