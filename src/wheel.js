// Giveaway wheel tab: rules, the spinning wheel, winner reveal and confetti.
//
// Every entrant in the draw gets a slice (sized by tickets), so big giveaways
// make a big wheel. Idle, the camera fits the whole wheel on screen; when you
// spin, it zooms onto the top of the wheel around the pointer. Only the
// visible slices are drawn each frame.
//
// Fairness: the winner is chosen with crypto randomness (weighted by tickets)
// from everyone in the draw; the wheel then decelerates to land on them.
(() => {
  'use strict';
  const GW = globalThis.GW;
  const K = GW.KEYS;
  const local = chrome.storage.local;
  const sync = chrome.storage.sync;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n) => (n == null ? '–' : Number(n).toLocaleString());
  const TAU = Math.PI * 2;
  const mod = (a, m) => ((a % m) + m) % m;
  const rand01 = () => GW.randInt(1e9) / 1e9;
  const safeImg = (u) => (/^https:\/\/(pbs|abs)\.twimg\.com\//.test(u || '') ? u : '');
  const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

  const COLORS = ['#1d9bf0', '#7856ff', '#f91880', '#ff7a00', '#00ba7c', '#e0b400'];
  const ZOOM_NEIGHBOURS = 5; // slices visible each side of the pointer when zoomed
  const UNIT_ARC = 150; // wheel units of rim per slice (sets the wheel radius)
  // Speed limits, in pegs passing the pointer per second, so every tick/beep
  // gets played in full (the beep needs ~90 ms, frame timing included).
  const MAX_PEGS = { gameshow: 10, classic: 15, off: 15 };
  const IDLE_PEGS = 1.5;
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  let S = GW.blankSession();
  let settings = GW.withDefaults({});
  let past = {};
  let W = { tweetId: null, winners: [], rerolled: [] };
  const notFollowing = new Set();

  // wheel model
  let slices = []; // { e, a0, a1, color }
  let R = 520; // wheel radius in wheel units
  let rimW = 18;
  let angle = 0; // wheel rotation, radians clockwise

  // animation state
  let spinning = false;
  let dirty = false;
  let camT = 0; // 0 = whole wheel, 1 = zoomed on pointer
  let camAnim = null;
  let spinStep = null;
  let kick = 0; // pointer flick-back, 1 = fully bent
  let kickT = -1e9; // when the last peg slipped past the pointer (ms)
  let lastIdx = -1;
  let lastShown = null;
  let idleLast = 0;
  let minSpan = TAU; // narrowest slice (it passes the pointer fastest)
  let orderIds = []; // slice order, kept stable across rebuilds
  let pendingSession; // session update that arrived mid-spin

  // ---------------------------------------------------------------- data
  const ctx = () => ({ authorId: S.authorId, myId: S.myId, authorHandle: S.authorHandle, pastIds: GW.pastIdsExcept(past, S.tweetId), now: Date.now() });
  const evaluate = () => GW.evaluate(S, settings, ctx());
  function myW() {
    if (W.tweetId !== S.tweetId) W = { tweetId: S.tweetId, winners: [], rerolled: [] };
    W.rerolled = W.rerolled || [];
    return W;
  }
  function outIds() {
    const w = myW();
    return new Set([...w.winners.map((x) => x.id), ...w.rerolled, ...notFollowing]);
  }
  const poolOf = (ev) => { const out = outIds(); return ev.entrants.filter((e) => !out.has(e.user.id)); };
  const wanted = () => Math.max(1, Math.floor(Number(settings.winners)) || 1);

  function persistWinners() {
    const w = myW();
    past = { ...past, [S.tweetId]: w.winners.map(({ id, handle }) => ({ id, handle })) };
    local.set({ [K.winners]: w, [K.past]: past });
  }

  let settingsTimer;
  function saveSettings() {
    clearTimeout(settingsTimer);
    settingsTimer = setTimeout(() => sync.set({ [K.settings]: settings }), 300);
  }

  // ---------------------------------------------------------------- wheel model
  function sliceIndexAt(phi) {
    let lo = 0, hi = slices.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (slices[mid].a0 <= phi) lo = mid; else hi = mid - 1;
    }
    return lo;
  }
  const pointerPhi = () => mod(-Math.PI / 2 - angle, TAU);
  // radians the wheel still has to turn for the pointer to reach local angle phi
  const turnTo = (phi) => mod(pointerPhi() - phi, TAU);
  // radians per ms
  const idleSpeed = () => Math.min(TAU / 45000, (minSpan * IDLE_PEGS) / 1000);
  const maxSpeed = () => Math.min(2 * TAU, minSpan * (MAX_PEGS[style()] || 15)) / 1000;

  // Everyone in the draw stays on the wheel (drawn winners are dimmed), and
  // the person under the pointer stays under the pointer across rebuilds.
  function rebuild() {
    if (spinning) { dirty = true; return; }
    dirty = false;
    let keep = null;
    if (slices.length) {
      const phi = pointerPhi();
      const s = slices[sliceIndexAt(phi)];
      keep = { id: s.e.user.id, frac: (phi - s.a0) / (s.a1 - s.a0 || 1) };
    }
    const ev = evaluate();
    // keep the existing order; newcomers go on the end
    const byId = new Map(ev.entrants.map((e) => [e.user.id, e]));
    const list = [];
    for (const id of orderIds) {
      const e = byId.get(id);
      if (e) { list.push(e); byId.delete(id); }
    }
    for (const e of byId.values()) list.push(e);
    orderIds = list.map((e) => e.user.id);
    const total = list.reduce((a, e) => a + e.tickets, 0) || 1;
    let a = 0;
    slices = list.map((e, i) => {
      const span = (e.tickets / total) * TAU;
      let c = i % COLORS.length;
      if (i === list.length - 1 && i > 0 && c === 0) c = 3;
      const s = { e, a0: a, a1: a + span, color: COLORS[c] };
      a += span;
      return s;
    });
    minSpan = slices.reduce((m, x) => Math.min(m, x.a1 - x.a0), TAU);
    const n = Math.max(1, slices.length);
    R = Math.max(520, (n * UNIT_ARC) / (TAU * 0.82));
    rimW = Math.min(R * 0.035, ((TAU * R) / n) * 0.2);
    if (keep) {
      const s = slices.find((x) => x.e.user.id === keep.id);
      if (s) angle = -Math.PI / 2 - (s.a0 + (s.a1 - s.a0) * keep.frac);
    } else if (slices.length) {
      angle = -Math.PI / 2 - (slices[0].a0 + slices[0].a1) / 2;
    }
    lastIdx = slices.length ? sliceIndexAt(pointerPhi()) : -1;
    renderInfo(ev, poolOf(ev));
    requestDraw();
  }

  function applyPendingSession() {
    if (pendingSession === undefined) return;
    const prevTweet = S.tweetId;
    S = GW.hydrateSession(pendingSession);
    pendingSession = undefined;
    $('updateEntries').hidden = true;
    if (S.tweetId !== prevTweet) { notFollowing.clear(); slices = []; orderIds = []; }
    rebuild();
    renderWinners();
  }

  // Batch data updates and run them between frames.
  let quietPending = false;
  function scheduleQuietRebuild() {
    if (quietPending) return;
    quietPending = true;
    const run = () => {
      quietPending = false;
      if (spinning || camT > 0 || !$('reveal').hidden) { setTimeout(scheduleQuietRebuild, 500); return; }
      applyPendingSession();
    };
    if (window.requestIdleCallback) requestIdleCallback(run, { timeout: 1500 });
    else setTimeout(run, 300);
  }

  // ---------------------------------------------------------------- camera
  const stage = $('stage');
  const cv = $('wheel');
  const g = cv.getContext('2d');
  const pointer = $('pointer');
  const hub = $('hub');
  const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

  const camMain = {};
  function camera(t = camT, o = {}) {
    const vw = stage.clientWidth, vh = stage.clientHeight;
    const Ro = R + rimW;
    const TOP = 46; // room for the pointer
    const kFit = Math.max(1e-4, Math.min(vw * 0.94, vh - TOP - 14) / (2 * Ro));
    const topFit = Math.max(TOP, vh / 2 - Ro * kFit);
    const arc = (TAU * R) / Math.max(1, slices.length);
    const kZoom = Math.max(kFit * 1.6, (vw * 0.92) / ((2 * ZOOM_NEIGHBOURS + 1) * arc));
    const e = ease(t);
    const k = Math.exp(Math.log(kFit) + (Math.log(kZoom) - Math.log(kFit)) * e);
    const top = topFit + (TOP - topFit) * e;
    o.vw = vw; o.vh = vh; o.k = k; o.top = top; o.cx = vw / 2; o.cy = top + Ro * k;
    return o;
  }

  function zoomTo(target, ms) {
    if (camT === target && !camAnim) return Promise.resolve();
    return new Promise((done) => {
      camAnim = { from: camT, to: target, t0: animNow(), ms, done };
      startLoop();
    });
  }

  // ---------------------------------------------------------------- render loop
  let loopOn = false;
  function startLoop() {
    if (loopOn) return;
    loopOn = true;
    requestAnimationFrame(loop);
  }
  function requestDraw() { startLoop(); }

  // Slow, silent drift while waiting for a spin (not while a winner is shown).
  const idling = () => !spinning && !camAnim && camT === 0 && $('reveal').hidden && slices.length > 0 && !reduceMotion;

  // Animation clock. When the browser skips frames (its own garbage
  // collection etc.), following the real clock makes the wheel jump ahead by
  // everything it missed. Instead the missed time becomes "lag" that is paid
  // back smoothly over the next ~½ s, so the wheel never visibly jumps.
  let lag = 0, lastRaw = 0, frameMs = 1000 / 60;
  const animNow = () => performance.now() - lag;
  function animClock(raw) {
    const dt = lastRaw && loopOn ? raw - lastRaw : 0;
    lastRaw = raw;
    if (dt > 0 && dt < 250) {
      if (dt < frameMs * 1.4) frameMs += (dt - frameMs) * 0.05; // learn the refresh interval
      else lag += dt - frameMs; // skipped frame(s): show one frame's worth of motion
      // pay the lag back gently (typically only a few % faster for a moment)
      lag = lag < 0.05 ? 0 : lag * Math.exp(-Math.min(dt, frameMs) / 150);
    }
    return raw - lag;
  }

  let frameT = 0, prevFrameT = 0, prevFrameAngle = 0;
  function loop(raw) {
    const now = animClock(raw);
    let active = false;
    frameT = now;
    syncClock();
    labelBudget = 4; // shared by prepare() and draw() this frame
    prepare();
    if (idling()) {
      if (idleLast) angle += idleSpeed() * Math.min(50, now - idleLast);
      idleLast = now;
      active = true;
    } else idleLast = 0;
    if (camAnim) {
      const x = Math.min(1, Math.max(0, (now - camAnim.t0) / camAnim.ms));
      camT = camAnim.from + (camAnim.to - camAnim.from) * x;
      if (x >= 1) { const d = camAnim.done; camAnim = null; d(); } else active = true;
    }
    if (spinStep && spinStep(now)) active = true;
    if (kick > 0.01) active = true;
    draw();
    if (window.__gwFrame) window.__gwFrame(raw, angle, camT); // test hook
    prevFrameT = now;
    prevFrameAngle = angle;
    if (active) requestAnimationFrame(loop);
    else { loopOn = false; lastRaw = 0; }
  }

  function resize() {
    const dpr = devicePixelRatio || 1;
    const w = Math.round(stage.clientWidth * dpr), h = Math.round(stage.clientHeight * dpr);
    if (cv.width === w && cv.height === h) return;
    cv.width = w;
    cv.height = h;
    draw(); // resizing clears the canvas; repaint now rather than show a blank frame
  }
  new ResizeObserver(resize).observe(stage);

  // ---- bitmap caches: each avatar and label is rendered once, then blitted
  const AV = 128; // avatar bitmap size (px)
  const LF = 48; // label font size in the cache (px)
  const CACHE_MAX = 900; // bitmaps kept per cache (oldest dropped first)
  const trim = (m) => { if (m.size > CACHE_MAX) { let k = m.size - CACHE_MAX + 100; for (const key of m.keys()) { if (k-- <= 0) break; m.delete(key); } } };
  const avCache = new Map();
  // Finished bitmaps are swapped for ImageBitmaps: drawing a <canvas> makes
  // the browser snapshot it every time, an ImageBitmap is drawn as-is.
  function toBitmap(c, use) {
    if (!window.createImageBitmap) return;
    createImageBitmap(c).then(use, () => {});
  }
  function makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  // Per-entrant avatar info, worked out once (not every frame).
  function avInfo(e) {
    if (!e._av) {
      const u = e.user;
      const url = safeImg(GW.avatarAt(u.avatar, '200x200')) || safeImg(u.avatar);
      const letter = (u.handle || '?')[0].toUpperCase();
      e._av = { url, letter, key: url || 'letter:' + letter };
    }
    return e._av;
  }
  function avatarBitmap(e) {
    const { url, letter, key } = avInfo(e);
    let entry = avCache.get(key);
    if (entry) return entry.canvas;
    trim(avCache);
    entry = { canvas: null };
    avCache.set(key, entry);
    const build = (src) => {
      const c = makeCanvas(AV, AV);
      const x = c.getContext('2d');
      x.beginPath();
      x.arc(AV / 2, AV / 2, AV / 2, 0, TAU);
      x.fillStyle = '#536471';
      x.fill();
      if (src) {
        x.save();
        x.clip();
        x.drawImage(src, 0, 0, AV, AV);
        x.restore();
      } else {
        x.fillStyle = '#fff';
        x.font = `800 ${AV * 0.5}px ${FONT}`;
        x.textAlign = 'center';
        x.textBaseline = 'middle';
        x.fillText(letter, AV / 2, AV / 2 + 3);
      }
      entry.canvas = c;
      toBitmap(c, (b) => { entry.canvas = b; });
      requestDraw();
    };
    if (!url) build(null);
    else {
      const im = new Image();
      im.referrerPolicy = 'no-referrer';
      im.src = url;
      // decode off the main thread; give up on slow photos after 8 s (letter instead)
      const timer = setTimeout(() => { if (!entry.canvas) build(null); }, 8000);
      im.decode().then(() => { clearTimeout(timer); build(im); }, () => { clearTimeout(timer); build(null); });
    }
    return null;
  }

  const labelCache = new Map();
  const measure = makeCanvas(1, 1).getContext('2d');
  function labelBitmap(e, make = true) {
    const key = e._lkey, text = e._label, dim = e._out;
    let c = labelCache.get(key);
    if (c || !make) return c || null;
    trim(labelCache);
    measure.font = `800 ${LF}px ${FONT}`;
    const pad = Math.ceil(LF * 0.12);
    c = makeCanvas(Math.ceil(measure.measureText(text).width) + pad * 2, Math.ceil(LF * 1.35));
    const x = c.getContext('2d');
    x.font = `800 ${LF}px ${FONT}`;
    x.textBaseline = 'middle';
    x.lineJoin = 'round';
    x.lineWidth = LF * 0.16;
    x.strokeStyle = 'rgba(0,0,0,.35)';
    x.strokeText(text, pad, c.height / 2);
    x.fillStyle = dim ? 'rgba(255,255,255,.55)' : '#fff';
    x.fillText(text, pad, c.height / 2);
    c.__new = true;
    labelCache.set(key, c);
    toBitmap(c, (b) => { if (labelCache.get(key) === c) labelCache.set(key, b); });
    return c;
  }

  // Which slice indexes can be on screen (reuses one array).
  const visBuf = [];
  function visibleIndexes(cam) {
    const n = slices.length;
    visBuf.length = 0;
    const rMin = R - (cam.vh - cam.top) / cam.k; // wheel radius at the bottom of the screen
    const ratio = rMin <= R * 0.05 ? 2 : (cam.vw / 2 + 80) / (rMin * cam.k);
    if (ratio >= 1) { for (let i = 0; i < n; i++) visBuf.push(i); return visBuf; }
    const h = Math.asin(ratio);
    const phi = pointerPhi();
    let i = sliceIndexAt(mod(phi - h, TAU));
    const end = sliceIndexAt(mod(phi + h, TAU));
    for (let guard = 0; guard <= n; guard++) {
      visBuf.push(i);
      if (i === end) break;
      i = (i + 1) % n;
    }
    return visBuf;
  }

  // Only touch the DOM when a value actually changes.
  const domLast = new Map(); // element -> { prop: last value }
  function setPx(el, prop, v) {
    let o = domLast.get(el);
    if (!o) domLast.set(el, (o = {}));
    if (o[prop] !== v) { o[prop] = v; el.style[prop] = v + 'px'; }
  }
  let lastRot = NaN, lastHubGone = null;
  function setPointerRot(deg) {
    if (deg !== lastRot) { lastRot = deg; pointer.style.transform = 'rotate(' + deg + 'deg)'; }
  }

  // Things that only change on rebuild / resize / a new winner, cached so a
  // frame allocates almost nothing (fewer garbage-collection pauses).
  const cache = { R: 0, rim: null, shade: null, fadeW: 0, fadeL: null, fadeR: null };
  // Winner / out flags and the label text live on each entrant (e._win,
  // e._out, e._label, e._lkey), refreshed only when the marks change.
  const mk = { w: null, nw: -1, nr: -1, nf: -1, slices: null, ver: 0 };
  function marks() {
    const w = myW();
    if (mk.w === w && mk.nw === w.winners.length && mk.nr === w.rerolled.length && mk.nf === notFollowing.size && mk.slices === slices) return mk;
    mk.w = w; mk.nw = w.winners.length; mk.nr = w.rerolled.length; mk.nf = notFollowing.size; mk.slices = slices; mk.ver++;
    const winnersIdx = new Map(w.winners.map((x, i) => [x.id, i]));
    const out = outIds();
    for (const s of slices) {
      const e = s.e, wi = winnersIdx.get(e.user.id);
      e._win = wi === undefined ? -1 : wi;
      e._out = wi === undefined && out.has(e.user.id);
      e._label = (wi !== undefined ? '🏆 #' + (wi + 1) + ' ' : '') + '@' + e.user.handle;
      e._lkey = (e._out ? 'd' : 'n') + e._label;
    }
    return mk;
  }
  function wheelGradients() {
    if (cache.R !== R || cache.rimW !== rimW) {
      const Ro = R + rimW;
      cache.rim = g.createLinearGradient(-Ro, -Ro, Ro, Ro);
      cache.rim.addColorStop(0, '#ffe8a3'); cache.rim.addColorStop(0.5, '#c8902e'); cache.rim.addColorStop(1, '#ffe8a3');
      cache.shade = g.createRadialGradient(0, 0, R * 0.15, 0, 0, R);
      cache.shade.addColorStop(0, 'rgba(255,255,255,.14)');
      cache.shade.addColorStop(0.65, 'rgba(255,255,255,0)');
      cache.shade.addColorStop(1, 'rgba(0,0,0,.25)');
      cache.R = R;
      cache.rimW = rimW;
    }
    return cache;
  }

  let labelBudget = 0; // new label renders allowed this frame
  function draw() {
    const dpr = devicePixelRatio || 1;
    const cam = camera(camT, camMain);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, cam.vw, cam.vh);

    // pointer + hub follow the camera
    setPx(pointer, 'top', Math.round(cam.top - 14));
    const hubGone = cam.cy - 75 > cam.vh - 10 || camT > 0.05;
    if (lastHubGone !== hubGone) { lastHubGone = hubGone; hub.classList.toggle('gone', hubGone); }
    if (!hubGone) {
      const hubSize = Math.round(Math.max(64, Math.min(150, R * cam.k * 0.34)));
      setPx(hub, 'left', Math.round(cam.cx));
      setPx(hub, 'top', Math.round(cam.cy));
      setPx(hub, 'width', hubSize);
      setPx(hub, 'fontSize', Math.round(hubSize * 0.2));
    }

    g.save();
    g.translate(cam.cx, cam.cy);
    g.scale(cam.k, cam.k);
    const px = 1 / cam.k; // one screen pixel in wheel units

    // rim
    const Ro = R + rimW;
    const rimDraw = Math.max(rimW, 9 * px); // stays visible on huge wheels
    g.beginPath();
    g.arc(0, 0, Math.max(Ro, R + rimDraw) + 4 * px, 0, TAU);
    g.fillStyle = '#10151b';
    g.fill();
    const grads = wheelGradients();
    g.beginPath();
    g.arc(0, 0, R + rimDraw / 2, 0, TAU);
    g.lineWidth = rimDraw;
    g.strokeStyle = grads.rim;
    g.stroke();

    g.rotate(angle);
    if (!slices.length) {
      g.beginPath();
      g.arc(0, 0, R, 0, TAU);
      g.fillStyle = '#1c232b';
      g.fill();
      g.restore();
      g.fillStyle = '#8b98a5';
      g.font = `700 20px ${FONT}`;
      g.textAlign = 'center';
      g.fillText(S.tweetId ? 'No eligible entrants' : 'No giveaway yet', cam.cx, cam.cy);
      fadeEdges(cam);
      setPointerRot(0);
      return;
    }

    marks();
    const vis = visibleIndexes(cam);
    const n = slices.length;

    // wedges
    for (let vi = 0; vi < vis.length; vi++) {
      const s = slices[vis[vi]];
      g.beginPath();
      g.moveTo(0, 0);
      g.arc(0, 0, R, s.a0, s.a1);
      g.closePath();
      g.fillStyle = s.color;
      g.fill();
      if (s.e._win >= 0) { g.fillStyle = 'rgba(255,215,94,.38)'; g.fill(); }
      else if (s.e._out) { g.fillStyle = 'rgba(8,10,13,.62)'; g.fill(); }
    }
    // shading
    g.beginPath();
    g.arc(0, 0, R, 0, TAU);
    g.fillStyle = grads.shade;
    g.fill();

    // separators + pegs (only when slices are wide enough on screen)
    const arcPx = ((TAU * R) / n) * cam.k;
    if (n > 1 && arcPx > 3) {
      g.lineWidth = 1.5 * px;
      g.strokeStyle = 'rgba(0,0,0,.3)';
      g.beginPath();
      for (let vi = 0; vi < vis.length; vi++) {
        const a = slices[vis[vi]].a0;
        g.moveTo(0, 0);
        g.lineTo(Math.cos(a) * R, Math.sin(a) * R);
      }
      g.stroke();
    }
    if (arcPx > 9) {
      const pegR = Math.min(rimW * 0.32, 6 * px);
      const pr = R + rimW / 2;
      g.fillStyle = '#fff6d1';
      g.beginPath();
      for (let vi = 0; vi < vis.length; vi++) {
        const a = slices[vis[vi]].a0;
        const x = Math.cos(a) * pr, y = Math.sin(a) * pr;
        g.moveTo(x + pegR, y);
        g.arc(x, y, pegR, 0, TAU);
      }
      g.fill();
    }

    // avatars + handles
    for (let vi = 0; vi < vis.length; vi++) {
      const s = slices[vis[vi]];
      const span = s.a1 - s.a0;
      const mid = (s.a0 + s.a1) / 2;
      const size = Math.min(R * 0.3, 2 * (R * 0.8) * Math.sin(Math.min(span, Math.PI) / 2) * 0.84);
      const sizePx = size * cam.k;
      if (sizePx < 5) continue;
      const rr = R - size / 2 - Math.max(rimW * 0.4, R * 0.012);
      const cx = Math.cos(mid) * rr, cy = Math.sin(mid) * rr;
      const isWin = s.e._win >= 0;
      const isOut = s.e._out;
      const half = size / 2;

      const bmp = sizePx >= 12 ? avatarBitmap(s.e) : null;
      if (bmp) {
        // "up" points out toward the rim: upright under the pointer, upside down opposite it
        g.save();
        g.translate(cx, cy);
        g.rotate(mid + Math.PI / 2);
        g.drawImage(bmp, -half, -half, size, size);
        g.restore();
      } else {
        g.beginPath();
        g.arc(cx, cy, half, 0, TAU);
        g.fillStyle = '#536471';
        g.fill();
      }
      if (sizePx >= 12) {
        g.beginPath();
        g.arc(cx, cy, half, 0, TAU);
        if (isOut) { g.fillStyle = 'rgba(8,10,13,.5)'; g.fill(); }
        g.lineWidth = Math.max(2 * px, size * 0.06);
        g.strokeStyle = isWin ? '#ffd75e' : '#fff';
        g.stroke();
      }

      // handle, reading along the radius
      const fs = Math.min(size * 0.3, 46);
      if (fs * cam.k < 9) continue;
      const xEnd = rr - half - size * 0.18;
      const maxW = Math.min(xEnd - R * 0.12, size * 4);
      if (maxW * cam.k <= 30) continue;
      const lb = labelBitmap(s.e, labelBudget > 0);
      if (!lb) { requestDraw(); continue; } // rendered over the next frames
      if (lb.__new) { lb.__new = false; labelBudget--; }
      let sc = fs / LF;
      if (lb.width * sc > maxW) sc = maxW / lb.width;
      const dw = lb.width * sc, dh = lb.height * sc;
      // fixed to the wheel (never flips), reading from the centre out to the photo
      g.save();
      g.rotate(mid);
      g.drawImage(lb, xEnd - dw, -dh / 2, dw, dh);
      g.restore();
    }
    g.restore();
    fadeEdges(cam);

    // ticker
    const phi = pointerPhi();
    const idx = sliceIndexAt(phi);
    if (idx !== lastIdx) {
      lastIdx = idx;
      if (spinning) {
        // The peg passed somewhere between the last frame and this one; find
        // when, so the sound lands on time instead of on the next frame.
        let when = frameT;
        const moved = angle - prevFrameAngle;
        if (prevFrameT && moved > 0) {
          const crossAngle = -Math.PI / 2 - slices[mod(idx + 1, n)].a0; // boundary just passed
          const f = Math.min(1, Math.max(0, mod(crossAngle - prevFrameAngle, TAU) / moved));
          when = prevFrameT + f * (frameT - prevFrameT);
        }
        kickT = when;
        tickSound(when + lag);
      }
    }

    // Pointer bends as the next peg pushes into it, and springs back from the
    // exact moment it slipped past. Both follow the wheel's position and the
    // clock, not the frame count, so every peg looks the same at any speed.
    const since = frameT - kickT;
    kick = since >= 0 ? Math.exp(-since / 85) : 0;
    if (kick < 0.01) kick = 0;
    let bend = 0;
    if (n > 1 && spinning) {
      const sl = slices[idx];
      const pxPerMs = frameT > prevFrameT ? Math.abs(angle - prevFrameAngle) * R * cam.k / (frameT - prevFrameT) : 0;
      // ~50 ms of travel, so it's visible for a few frames even at full speed
      const zone = Math.min(Math.max(22, pxPerMs * 50), (sl.a1 - sl.a0) * R * cam.k * 0.45);
      const dist = (phi - sl.a0) * R * cam.k; // px until the next peg
      if (zone > 2 && dist < zone) bend = 1 - dist / zone;
    }
    setPointerRot(Math.round(-280 * Math.max(kick, bend)) / 10);
  }

  // Soft fade at the left/right edges, drawn on the canvas (cheaper than a CSS mask).
  function fadeEdges(cam) {
    const fw = Math.round(cam.vw * 0.06);
    if (fw < 2) return;
    if (cache.fadeW !== cam.vw) {
      cache.fadeW = cam.vw;
      cache.fadeL = g.createLinearGradient(0, 0, fw, 0);
      cache.fadeL.addColorStop(0, 'rgba(0,0,0,1)');
      cache.fadeL.addColorStop(1, 'rgba(0,0,0,0)');
      cache.fadeR = g.createLinearGradient(cam.vw - fw, 0, cam.vw, 0);
      cache.fadeR.addColorStop(0, 'rgba(0,0,0,0)');
      cache.fadeR.addColorStop(1, 'rgba(0,0,0,1)');
    }
    g.save();
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = cache.fadeL;
    g.fillRect(0, 0, fw, cam.vh);
    g.fillStyle = cache.fadeR;
    g.fillRect(cam.vw - fw, 0, fw, cam.vh);
    g.restore();
  }

  // ---------------------------------------------------------------- sound
  // Synthesized (no audio files).
  //   classic  – soft tick on each slice
  //   gameshow – electronic game-show beep on each slice
  // Both end with the same short chime when the wheel stops.
  let ac = null;
  let master = null;
  let lastTick = 0;
  const style = () => (['off', 'classic', 'gameshow'].includes(settings.soundStyle) ? settings.soundStyle : 'classic');

  // Every sound is scheduled a little ahead and fades in/out smoothly; a
  // sound scheduled "now" often starts late and skips its fade-in (= a pop).
  const AHEAD = 0.02; // seconds

  function audioInit() {
    if (style() === 'off') return;
    try {
      if (!ac) {
        ac = new AudioContext({ latencyHint: 'interactive' });
        master = ac.createGain();
        master.gain.value = 0.9;
        master.connect(ac.destination);
        renderSfx();
      }
      if (ac.state === 'suspended') ac.resume();
    } catch (_) { ac = null; }
  }

  // Click-free envelope: linear fade in, hold, smooth exponential fade out.
  function voice(node, t, vol, attack, hold, release, c = ac, dest = master) {
    const gn = c.createGain();
    gn.gain.setValueAtTime(0, t);
    gn.gain.linearRampToValueAtTime(vol, t + attack);
    gn.gain.setValueAtTime(vol, t + attack + hold);
    gn.gain.setTargetAtTime(0, t + attack + hold, release / 4);
    node.connect(gn).connect(dest);
    return t + attack + hold + release * 1.5; // safe stop time (gain is ~0 by then)
  }
  function tone(freq, start, dur, vol, type = 'triangle', c = ac, dest = master) {
    const o = c.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const attack = 0.006;
    const end = voice(o, start, vol, attack, 0, Math.max(0.02, dur - attack), c, dest);
    o.start(start);
    o.stop(end);
  }
  function beep(t, c = ac, dest = master) {
    // lower, rounder game-show beep: square wave through a gentle low-pass
    const o = c.createOscillator(), lp = c.createBiquadFilter();
    o.type = 'square';
    o.frequency.value = 330;
    lp.type = 'lowpass';
    lp.frequency.value = 1100;
    lp.Q.value = 0.5;
    o.connect(lp);
    const end = voice(lp, t, 0.14, 0.006, 0.03, 0.03, c, dest);
    o.start(t);
    o.stop(end);
  }

  // The per-peg sounds are rendered once into buffers, so each peg plays one
  // node instead of building a little graph (less work + garbage mid-spin).
  const sfx = {};
  function renderSfx() {
    if (!window.OfflineAudioContext) return;
    const sr = ac.sampleRate;
    const make = (name, secs, fn) => {
      try {
        const oc = new OfflineAudioContext(1, Math.ceil(sr * secs), sr);
        fn(oc, oc.destination);
        oc.startRendering().then((b) => { sfx[name] = b; }, () => {});
      } catch (_) {}
    };
    make('gameshow', 0.12, (c, d) => beep(0, c, d));
    make('classic', 0.1, (c, d) => tone(1700, 0, 0.04, 0.08, 'triangle', c, d));
  }
  function playPeg(st, t) {
    const b = sfx[st];
    if (b) {
      const src = ac.createBufferSource();
      src.buffer = b;
      src.connect(master);
      src.start(t);
    } else if (st === 'gameshow') beep(t);
    else tone(1700, t, 0.04, 0.08);
  }

  // Map page time (ms) to audio time (s). The audio clock advances in
  // chunks, so track the highest offset seen, letting it relax slowly.
  let clockOffset = -Infinity;
  function syncClock() {
    if (!ac || ac.state !== 'running') return;
    const o = ac.currentTime - performance.now() / 1000;
    clockOffset = Math.max(o, clockOffset - 0.0005);
  }
  const LEAD = 0.035; // constant delay so every sound can be scheduled exactly

  // `at` = page time (ms) the peg passed the pointer.
  function tickSound(at = performance.now()) {
    if (style() === 'off' || !ac || ac.state !== 'running') return;
    const gap = style() === 'gameshow' ? 60 : 35; // ms; safety only, the speed cap keeps pegs further apart
    if (at - lastTick < gap) return;
    lastTick = at;
    syncClock();
    const t = Math.max(ac.currentTime + 0.003, at / 1000 + clockOffset + LEAD);
    playPeg(style(), t);
  }

  function bounceSound() {
    if (style() === 'off' || !ac) return;
    tone(247, ac.currentTime + AHEAD, 0.09, 0.09, 'sine');
  }

  function fanfare() {
    if (style() === 'off' || !ac) return;
    const t = ac.currentTime + AHEAD + 0.01;
    [523, 659, 784].forEach((f, i) => tone(f, t + i * 0.11, 0.18, 0.15));
    tone(1047, t + 0.33, 0.7, 0.16);
    tone(784, t + 0.33, 0.7, 0.09, 'sine');
  }

  // Short preview when the sound option is changed: a slowing run of ticks.
  function previewSound() {
    audioInit();
    if (style() === 'off' || !ac) return;
    let at = 0;
    for (let i = 0; i < 8; i++) {
      at += 70 + i * i * 9;
      setTimeout(() => { lastTick = 0; tickSound(); }, at);
    }
  }

  // ---------------------------------------------------------------- picking
  function setStatus(msg) { $('status').textContent = msg || ''; }

  // Everything is decided from the collected data; nothing is looked up on
  // Twitter during the draw. Resolves to { e, unverified } or null.
  async function pickWinner(pool) {
    if (!pool.length) return null;
    const e = pool[GW.pickIndex(pool)];
    return { e, unverified: !!(settings.mustFollow && e.followUnknown) };
  }

  // Keep every photo + name the wheel is about to show ready in advance:
  // the whole wheel when it's small, otherwise the zoomed view plus the next
  // 40 slots ahead of the pointer (the speed cap means that's ~4 s of lead).
  // Also around the winner's slot once the stop is planned.
  const LOOK_AHEAD = 40, LOOK_BEHIND = 10, SMALL_WHEEL = 60;
  let focusIdx = -1;
  let ready = false;
  function preloadAround(idx) { focusIdx = idx; }
  let prepP = -1, prepF = -1, prepVer = -1;
  function prepVisit(i, n) {
    const e = slices[mod(i, n)].e;
    let missing = 0;
    if (!avatarBitmap(e)) missing++;
    if (!labelBitmap(e, false)) {
      if (labelBudget-- > 0) labelBitmap(e).__new = false;
      else missing++;
    }
    return missing;
  }
  function prepare() {
    const n = slices.length;
    if (!n) { ready = true; return; }
    const ver = marks().ver;
    const p = n <= SMALL_WHEEL ? 0 : sliceIndexAt(pointerPhi());
    // nothing new can be needed until the pointer reaches another slice
    if (ready && p === prepP && focusIdx === prepF && ver === prepVer) return;
    prepP = p; prepF = focusIdx; prepVer = ver;
    let missing = 0;
    if (n <= SMALL_WHEEL) for (let i = 0; i < n; i++) missing += prepVisit(i, n);
    else {
      for (let d = -LOOK_BEHIND; d <= LOOK_AHEAD; d++) missing += prepVisit(p - d, n); // the pointer moves toward lower indexes
      if (focusIdx >= 0) for (let d = -16; d <= 16; d++) missing += prepVisit(focusIdx + d, n);
    }
    const now = missing === 0;
    // (mid-spin the buttons are disabled anyway; re-checking them re-runs the rules = a hitch)
    if (now !== ready) { ready = now; if (!spinning) updateButtons(); }
    if (!ready) requestDraw();
  }

  // Deceleration that starts at speed v0 and stops exactly on the winner.
  // Where to stop inside slice s: a hair short of the next person's peg.
  function stopPhiFor(sl) {
    const span = sl.a1 - sl.a0;
    const near = Math.max(span * 0.02, Math.min(span * 0.08, 4 / (R * camera(1).k)));
    return { phi: sl.a0 + near, near };
  }
  // Smallest delta + k full turns inside [lo, hi], or null.
  function fitTurns(delta, lo, hi) {
    const D = delta + TAU * Math.max(0, Math.ceil((lo - delta) / TAU));
    return D <= hi ? D : null;
  }
  // Is this slot within (or near) the zoomed view?
  function onScreen(sl) {
    const cam = camera(1);
    const h = (cam.vw / 2 + 60) / (R * cam.k) + (sl.a1 - sl.a0);
    const a = turnTo((sl.a0 + sl.a1) / 2);
    return Math.min(a, TAU - a) < h;
  }
  // An off-screen slot (same ticket count, not already drawn) that the
  // wheel can reach in time, nearest to the ideal stopping distance.
  function swapPartner(sl, lo, hi, ideal) {
    const n = slices.length;
    const out = outIds();
    const L = sliceIndexAt(mod(pointerPhi() - ideal, TAU));
    for (let k = 0; k < n; k++) {
      for (const j of k ? [L + k, L - k] : [L]) {
        const c = slices[mod(j, n)];
        if (c === sl || c.e.tickets !== sl.e.tickets || out.has(c.e.user.id) || onScreen(c)) continue;
        const dd = turnTo(stopPhiFor(c).phi);
        if (dd >= lo && dd <= hi) return c;
      }
    }
    return null;
  }

  // The wheel creeps to within a hair of the next person's peg, holds there,
  // then bounces back onto the winner.
  const HOLD_MS = 150;
  const BOUNCE_MS = 950;
  function planStop(result, remaining, v0) {
    const TB = Math.max(1800, remaining - HOLD_MS - BOUNCE_MS * 0.5);
    // Decelerating from v0 over TB with ease-out power p covers v0*TB/p. Keep
    // p in [1.5, 3.2] so the wheel never has to speed up past the cap.
    const reach = v0 * TB;
    const lo = reach / 3.2, hi = reach / 1.5;
    const n = slices.length;
    let sl = result && slices.find((x) => x.e.user.id === result.e.user.id);
    let phiT;
    let bounce = 0;
    if (sl && n > 1) {
      if (fitTurns(turnTo(stopPhiFor(sl).phi), lo, hi) === null) {
        // Too far to reach at this speed (big wheels). Wait until the winner's
        // slot is off screen, then trade places with an off-screen slot that
        // is in reach. Everyone stays on the wheel; the pick was already made.
        if (onScreen(sl)) return null;
        const c = swapPartner(sl, lo, hi, reach / 2.4);
        if (c) {
          const tmp = c.e; c.e = sl.e; sl.e = tmp;
          orderIds = slices.map((x) => x.e.user.id);
          sl = c;
        }
      }
      const st = stopPhiFor(sl);
      phiT = st.phi;
      bounce = (sl.a1 - sl.a0) * (0.22 + 0.12 * rand01()) - st.near;
      preloadAround(slices.indexOf(sl));
    } else if (sl) phiT = sl.a0 + (sl.a1 - sl.a0) * rand01();
    else phiT = pointerPhi() - rand01() * TAU;
    const delta = turnTo(phiT);
    const D = fitTurns(delta, lo, hi) ?? delta + TAU * Math.max(0, Math.ceil((lo - delta) / TAU));
    return { base: angle, D, p: Math.max(1.2, reach / D), T: TB, bounce };
  }

  async function spin(rerollIndex = null) {
    if (spinning || !S.tweetId || !ready) return;
    hideReveal();
    rebuild();
    const pool = poolOf(evaluate());
    if (!pool.length || !slices.length) return setStatus('No one left in the draw.');

    spinning = true;
    updateButtons();
    audioInit();
    setStatus('');
    zoomTo(1, 900);

    const T = Math.min(120, Math.max(2, Number(settings.spinSeconds) || 8)) * 1000;
    // Full speed is capped so the tick/beep can keep up with every peg.
    const v0 = maxSpeed();
    const RAMP = Math.min(800, T * 0.2);
    let result;
    let resolved = false;
    pickWinner(pool).then((r) => { result = r; resolved = true; }, () => { result = null; resolved = true; });

    await new Promise((done) => {
      const t0 = animNow();
      let last = t0;
      let plan = null;
      let bounce = null;
      spinStep = (now) => {
        // rAF timestamps can be a little earlier than t0; never run time backwards
        const t = Math.max(0, now - t0);
        const dt = Math.max(0, now - last);
        if (!plan) {
          const k = Math.min(1, t / RAMP);
          const vi = Math.min(idleSpeed(), v0);
          angle += (vi + (v0 - vi) * k * k) * dt;
          if (resolved && t >= RAMP) {
            plan = planStop(result, T - t, v0); // null = keep cruising a moment longer
            if (plan) plan.t0 = now;
          }
        } else if (!bounce) {
          const x = Math.min(1, Math.max(0, (now - plan.t0) / plan.T));
          angle = plan.base + plan.D * (1 - Math.pow(1 - x, plan.p));
          if (x >= 1) {
            if (!plan.bounce) { spinStep = null; done(); return false; }
            bounce = { t0: now + HOLD_MS, from: angle, to: angle - plan.bounce, sounded: false };
          }
        } else {
          // hold against the peg, then a damped rock back onto the winner
          const bt = now - bounce.t0;
          if (bt >= 0 && !bounce.sounded) { bounce.sounded = true; bounceSound(); }
          if (bt >= BOUNCE_MS) { angle = bounce.to; spinStep = null; done(); return false; }
          angle = bt <= 0 ? bounce.from
            : bounce.to + (bounce.from - bounce.to) * Math.exp(-bt / 170) * Math.cos((bt * TAU) / 560);
        }
        last = Math.max(last, now);
        return true;
      };
      startLoop();
    });
    angle = mod(angle, TAU);
    spinning = false;
    requestDraw();

    if (!result) {
      setStatus(settings.mustFollow ? 'Nobody left in the draw who follows you.' : 'No one left in the draw.');
      updateButtons();
      return;
    }
    const rec = GW.winnerRecord(result.e, result.unverified);
    const w = myW();
    let index;
    if (rerollIndex !== null && w.winners[rerollIndex]) {
      w.rerolled.push(w.winners[rerollIndex].id);
      w.winners[rerollIndex] = rec;
      index = rerollIndex;
    } else {
      w.winners.push(rec);
      index = w.winners.length - 1;
    }
    persistWinners();
    renderWinners();
    rebuild(); // refreshes counts; the winner stays under the pointer
    updateButtons();
    await new Promise((r) => setTimeout(r, 700));
    showReveal(rec, index);
  }

  // ---------------------------------------------------------------- reveal + confetti
  function showReveal(rec, index) {
    lastShown = { rec, index };
    $('rRank').textContent = wanted() > 1 || index > 0 ? `🏆 Winner #${index + 1}` : '🏆 Winner';
    $('rImg').src = safeImg(GW.avatarAt(rec.avatar, '400x400')) || safeImg(rec.avatar) || 'icons/128.png';
    $('rImg').onerror = () => { $('rImg').onerror = null; $('rImg').src = safeImg(rec.avatar) || 'icons/128.png'; };
    $('rName').textContent = rec.name || rec.handle;
    $('rHandle').textContent = '@' + rec.handle;
    $('rHandle').href = 'https://x.com/' + encodeURIComponent(rec.handle);
    $('rMeta').textContent = [`${fmt(rec.followers)} followers`, rec.location, rec.did.join(' · ')].filter(Boolean).join('  ·  ');
    $('rQuote').textContent = rec.text || '';
    $('rWarn').textContent = rec.unverified ? "Couldn't confirm they follow you. Check their profile before announcing." : '';
    const more = myW().winners.length < wanted();
    $('rNext').hidden = !more;
    $('rNext').textContent = `Spin for winner #${myW().winners.length + 1}`;
    $('reveal').hidden = false;
    fanfare();
    confetti();
  }
  function hideReveal() { $('reveal').hidden = true; }
  function closeReveal() {
    if ($('reveal').hidden) return;
    hideReveal();
    zoomTo(0, 800).then(() => { if (dirty) rebuild(); });
  }

  const cc = $('confetti');
  const cg = cc.getContext('2d');
  let parts = [];
  let confRunning = false;
  const CONF_COLORS = ['#1d9bf0', '#7856ff', '#f91880', '#ff7a00', '#ffd400', '#00ba7c', '#ffffff'];
  function burst(x, y, count, dir, spread, power) {
    for (let i = 0; i < count; i++) {
      const a = dir + (Math.random() - 0.5) * spread;
      const v = power * (0.45 + Math.random() * 0.75);
      parts.push({
        x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
        w: 7 + Math.random() * 7, h: 10 + Math.random() * 10,
        rot: Math.random() * TAU, vr: (Math.random() - 0.5) * 0.35, tilt: Math.random() * TAU,
        color: CONF_COLORS[(Math.random() * CONF_COLORS.length) | 0], round: Math.random() < 0.25,
      });
    }
  }
  function confetti() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const dpr = devicePixelRatio || 1;
    cc.width = innerWidth * dpr;
    cc.height = innerHeight * dpr;
    cg.setTransform(dpr, 0, 0, dpr, 0, 0);
    const Wd = innerWidth, H = innerHeight;
    burst(Wd / 2, H * 0.42, 220, 0, TAU, 17);
    burst(0, H, 140, -Math.PI / 3, 0.7, 30);
    burst(Wd, H, 140, (-2 * Math.PI) / 3, 0.7, 30);
    [350, 750, 1200].forEach((ms, i) => setTimeout(() => burst(Wd * (0.2 + 0.3 * i), -10, 70, Math.PI / 2, 1.2, 6), ms));
    if (!confRunning) { confRunning = true; requestAnimationFrame(confLoop); }
  }
  function confLoop() {
    const H = innerHeight;
    cg.clearRect(0, 0, innerWidth, H);
    parts = parts.filter((p) => p.y < H + 40);
    for (const p of parts) {
      p.vy += 0.32;
      p.vx *= 0.985;
      p.vy *= 0.985;
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vr;
      p.tilt += 0.12;
      cg.save();
      cg.translate(p.x, p.y);
      cg.rotate(p.rot);
      cg.scale(1, Math.cos(p.tilt));
      cg.fillStyle = p.color;
      if (p.round) { cg.beginPath(); cg.arc(0, 0, p.w / 2, 0, TAU); cg.fill(); }
      else cg.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      cg.restore();
    }
    if (parts.length) requestAnimationFrame(confLoop);
    else { confRunning = false; cg.clearRect(0, 0, innerWidth, H); }
  }

  // ---------------------------------------------------------------- page UI
  $('form').innerHTML = GW.RULES_FORM;
  const app = $('app');

  function renderInfo(ev, pool) {
    if (!S.tweetId) {
      $('title').textContent = 'No giveaway yet';
      $('summary').innerHTML = 'Open your giveaway post on Twitter, click the extension icon, press <b>Use this post</b> and scan for entries.';
      $('post').innerHTML = '<div class="muted">No giveaway post selected.</div>';
      $('elig').innerHTML = '';
      $('counts').innerHTML = '';
      updateButtons(0);
      return;
    }
    const w = myW();
    $('title').textContent = w.winners.length >= wanted() ? 'All winners drawn 🎉' : 'Spin to pick a winner';
    $('summary').textContent = `${fmt(ev.entrants.length)} on the wheel · ${fmt(pool.length)} still in the draw · ${w.winners.length} of ${wanted()} winner${wanted() > 1 ? 's' : ''} drawn`;

    const url = `https://x.com/${encodeURIComponent(S.authorHandle || 'i')}/status/${S.tweetId}`;
    $('post').innerHTML = `<a href="${esc(url)}" target="_blank" rel="noopener">@${esc(S.authorHandle)}'s post</a>
      <div class="txt">${S.target ? esc(S.target.text) : ''}</div>`;
    const chips = Object.entries(ev.removed).sort((a, b) => b[1] - a[1])
      .map(([r, n]) => `<span>${fmt(n)} ${esc(GW.REASONS[r] || r)}</span>`).join('');
    $('elig').innerHTML = `<div><span class="big">${fmt(ev.entrants.length)}</span> <span class="muted">eligible of ${fmt(ev.total)} entrants${settings.bonusEntries ? ` · ${fmt(ev.tickets)} tickets` : ''}</span></div>
      ${chips ? `<div class="chips">${chips}</div>` : ''}
      ${settings.mustFollow && ev.unknownFollow ? `<div class="warn" style="font-size:12px;margin-top:6px">${fmt(ev.unknownFollow)} with unknown follow status. Checked in your Twitter tab if drawn.</div>` : ''}`;
    const c = S.target && S.target.counts;
    const part = (label, n, of) => `${label} <b>${fmt(n)}</b>${of != null ? `/${fmt(of)}` : ''}`;
    $('counts').innerHTML = `Collected: ${[
      part('replies', S.replies.size, c && c.reply), part('reposts', S.reposts.size, c && c.retweet),
      part('likes', S.likes.size, c && c.like), part('quotes', S.quotes.size, c && c.quote),
    ].join(' · ')}<br>To add more, scan in the panel on your Twitter tab, then click <b>Update entries</b> here.`;
    const pl = document.querySelector('[data-past-label]');
    const n = Object.entries(past).filter(([t]) => t !== S.tweetId).reduce((a, [, x]) => a + x.length, 0);
    if (pl) pl.textContent = `Exclude winners of my past giveaways (${n} saved)`;
    updateButtons(pool.length);
  }

  function renderWinners() {
    const w = myW();
    $('winners').innerHTML = w.winners.map((x, i) => {
      const src = safeImg(x.avatar);
      return `<div class="wchip">${src ? `<img src="${esc(src)}" alt="">` : '<div class="ph"></div>'}
        <div><div class="n">#${i + 1}</div><a class="h" href="https://x.com/${esc(encodeURIComponent(x.handle))}" target="_blank" rel="noopener">@${esc(x.handle)}</a>${x.unverified ? ' <span class="warn" title="Follow not confirmed">⚠</span>' : ''}</div>
        <button class="ghost" data-show="${i}">View</button><button class="ghost" data-reroll="${i}">Reroll</button></div>`;
    }).join('') + (w.winners.length ? '<button class="ghost small" id="clearWinners">Clear winners</button>' : '');
  }

  function updateButtons(poolSize) {
    if (poolSize === undefined) poolSize = S.tweetId ? poolOf(evaluate()).length : 0;
    const can = !spinning && !!S.tweetId && poolSize > 0 && ready;
    hub.disabled = !can;
    $('spinBtn').disabled = !can;
    const n = myW().winners.length;
    $('spinBtn').textContent = spinning ? 'Spinning…'
      : !ready && S.tweetId && poolSize > 0 ? 'Loading photos…'
      : n < wanted() ? (n ? `Spin for winner #${n + 1}` : 'Spin the wheel') : 'Spin for a bonus winner';
    for (const b of document.querySelectorAll('[data-reroll], #clearWinners, #rReroll, #rNext')) b.disabled = spinning;
  }

  function setCollapsed(v) {
    app.classList.toggle('collapsed', v);
    try { localStorage.setItem('gwRulesHidden', v ? '1' : ''); } catch (_) {}
  }

  GW.bindForm(app, () => settings, (k) => {
    saveSettings();
    if (k === 'soundStyle') return previewSound();
    if (k === 'spinSeconds') return;
    rebuild();
    renderWinners();
  });

  $('hideRules').onclick = () => setCollapsed(true);
  $('doneRules').onclick = () => setCollapsed(true);
  $('showRules').onclick = () => setCollapsed(false);
  hub.onclick = () => spin();
  $('updateEntries').onclick = () => {
    if (spinning || camT > 0 || !$('reveal').hidden) return setStatus('Finish this draw first, then update entries.');
    applyPendingSession();
    setStatus('Entries updated.');
  };
  $('spinBtn').onclick = () => spin();
  $('rClose').onclick = closeReveal;
  $('rNext').onclick = () => spin();
  $('rReroll').onclick = () => lastShown && spin(lastShown.index);
  $('reveal').addEventListener('click', (e) => { if (e.target === $('reveal')) closeReveal(); });
  $('winners').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || spinning) return;
    if (b.dataset.reroll) spin(Number(b.dataset.reroll));
    else if (b.dataset.show) showReveal(myW().winners[Number(b.dataset.show)], Number(b.dataset.show));
    else if (b.id === 'clearWinners' && confirm('Clear all drawn winners for this giveaway?')) {
      W = { tweetId: S.tweetId, winners: [], rerolled: [] };
      notFollowing.clear();
      persistWinners();
      renderWinners();
      rebuild();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea, select, button')) return;
    if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); if ($('reveal').hidden) spin(); }
    if (e.code === 'Escape') closeReveal();
  });

  chrome.storage.onChanged.addListener((ch, area) => {
    if (area === 'sync' && ch[K.settings]) {
      settings = GW.withDefaults(ch[K.settings].newValue);
      GW.fillForm(app, settings);
      rebuild();
    }
    if (area === 'local') {
      if (ch[K.session]) {
        // The wheel is a snapshot: new entries wait until you choose to add them.
        const nv = ch[K.session].newValue;
        pendingSession = nv;
        if (!nv || nv.tweetId !== S.tweetId) scheduleQuietRebuild(); // a different giveaway: switch
        else $('updateEntries').hidden = false;
      }
      if (ch[K.winners] && !spinning) {
        W = ch[K.winners].newValue || { tweetId: null, winners: [], rerolled: [] };
        renderWinners();
        rebuild();
      }
      if (ch[K.past]) past = ch[K.past].newValue || {};
    }
  });

  (async () => {
    const [l, s] = await Promise.all([local.get([K.session, K.past, K.winners]), sync.get(K.settings)]);
    settings = GW.withDefaults(s[K.settings]);
    past = l[K.past] || {};
    W = l[K.winners] || W;
    S = GW.hydrateSession(l[K.session]);
    GW.fillForm(app, settings);
    let hidden = false;
    try { hidden = localStorage.getItem('gwRulesHidden') === '1'; } catch (_) {}
    setCollapsed(hidden && !!S.tweetId);
    rebuild();
    renderWinners();
    resize();
    // Building the audio engine takes a moment: do it now, not on the first spin.
    const warm = () => audioInit();
    (window.requestIdleCallback || setTimeout)(warm);
    addEventListener('pointerdown', warm, { capture: true });
    addEventListener('keydown', warm, { capture: true });
  })();
})();
