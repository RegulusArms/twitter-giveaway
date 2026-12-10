// Eligibility rules and fair random picking.
(function (root) {
  const GW = (root.GW = root.GW || {});

  GW.DEFAULTS = {
    winners: 1,
    actions: { reply: 'entry', repost: 'off', like: 'off', quote: 'off' }, // off | entry | required
    directRepliesOnly: false,
    deadline: '',
    keywords: '',
    keywordMode: 'all',
    minMentions: 0,
    mustFollow: false,
    verifyUnknownFollow: true,
    locInclude: '',
    locExclude: '',
    minFollowers: 0,
    minAgeDays: 0,
    minTweets: 0,
    requireAvatar: false,
    requireBio: false,
    blueOnly: false,
    excludeProtected: false,
    excludeHandles: '',
    excludePastWinners: false,
    bonusEntries: false,
    spinSeconds: 8,
    soundStyle: 'classic', // off | classic | gameshow
  };

  GW.REASONS = {
    no_data: 'no profile data',
    self: 'you',
    excluded: 'excluded handle',
    late: 'entered after deadline',
    missing_reply: 'no reply',
    missing_repost: 'no repost',
    missing_like: 'no like',
    missing_quote: 'no quote',
    keywords: 'missing keywords',
    mentions: 'not enough tags',
    followers: 'too few followers',
    age: 'account too new',
    tweets: 'too few posts',
    avatar: 'no profile photo',
    bio: 'no bio',
    blue: 'not verified',
    protected: 'private account',
    loc_in: 'location not matched',
    loc_out: 'excluded location',
    past: 'past winner',
    not_following: "doesn't follow you",
    follow_unknown: 'follow status unknown',
  };

  const KINDS = ['reply', 'repost', 'like', 'quote'];
  const list = (s) => String(s || '').split(/[,\n;]+/).map((x) => x.trim()).filter(Boolean);
  const escRx = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Whole-word-ish match so "NY" doesn't match "Sunnyvale".
  const tokenRx = (tok) => new RegExp(`(?:^|[^\\p{L}\\p{N}_])${escRx(tok)}(?:$|[^\\p{L}\\p{N}_])`, 'iu');
  const anyToken = (text, toks) => toks.some((t) => tokenRx(t).test(text || ''));

  GW.locationMatches = anyToken;

  /**
   * S: session ({replies: Map, quotes: Map, reposts: Set, likes: Set, followers: Set, users: Map})
   * s: settings, ctx: {authorId, myId, authorHandle, pastIds:Set, now}
   */
  GW.evaluate = function (S, s, ctx) {
    const now = ctx.now || Date.now();
    const deadline = s.deadline ? Date.parse(s.deadline) : NaN;
    const enabled = KINDS.filter((k) => s.actions[k] && s.actions[k] !== 'off');
    const required = KINDS.filter((k) => s.actions[k] === 'required');
    const kw = list(s.keywords);
    const locIn = list(s.locInclude);
    const locOut = list(s.locExclude);
    const excl = new Set(list(s.excludeHandles).map((h) => h.replace(/^@/, '').toLowerCase()));
    const authorLc = (ctx.authorHandle || '').toLowerCase();

    const byUser = new Map();
    const touch = (uid) => {
      let r = byUser.get(uid);
      if (!r) byUser.set(uid, (r = { id: uid, did: {}, texts: [], late: false }));
      return r;
    };
    const addTexts = (kind, map) => {
      if (!enabled.includes(kind)) return;
      for (const [uid, items] of map) {
        const l = kind === 'reply' && s.directRepliesOnly ? items.filter((x) => x.direct) : items;
        if (!l.length) continue;
        const r = touch(uid);
        const onTime = isNaN(deadline) ? l : l.filter((x) => !x.createdAt || x.createdAt <= deadline);
        if (!onTime.length) { r.late = true; continue; }
        r.did[kind] = true;
        r.texts.push(...onTime);
      }
    };
    addTexts('reply', S.replies);
    addTexts('quote', S.quotes);
    if (enabled.includes('repost')) for (const uid of S.reposts) touch(uid).did.repost = true;
    if (enabled.includes('like')) for (const uid of S.likes) touch(uid).did.like = true;

    const kwOk = (text) => (s.keywordMode === 'any' ? kw.some((k) => anyToken(text, [k])) : kw.every((k) => anyToken(text, [k])));

    function check(r, u) {
      if (!u) return 'no_data';
      if (r.id === ctx.authorId || r.id === ctx.myId) return 'self';
      if (excl.has(u.handle.toLowerCase())) return 'excluded';
      if (!enabled.some((k) => r.did[k])) return r.late ? 'late' : 'missing_' + (enabled[0] || 'reply');
      for (const k of required) if (!r.did[k]) return r.late && (k === 'reply' || k === 'quote') ? 'late' : 'missing_' + k;
      if (kw.length && !r.texts.some((t) => kwOk(t.text))) return 'keywords';
      if (s.minMentions > 0) {
        const me = u.handle.toLowerCase();
        const tags = (t) => t.mentions.filter((m) => m !== authorLc && m !== me).length;
        if (!r.texts.some((t) => tags(t) >= s.minMentions)) return 'mentions';
      }
      if (s.minFollowers > 0 && !((u.followers ?? -1) >= s.minFollowers)) return 'followers';
      if (s.minAgeDays > 0 && !(u.createdAt && now - u.createdAt >= s.minAgeDays * 864e5)) return 'age';
      if (s.minTweets > 0 && !((u.tweets ?? -1) >= s.minTweets)) return 'tweets';
      if (s.requireAvatar && u.defaultAvatar) return 'avatar';
      if (s.requireBio && !String(u.bio || '').trim()) return 'bio';
      if (s.blueOnly && !(u.blue || u.verified)) return 'blue';
      if (s.excludeProtected && u.protected) return 'protected';
      if (locIn.length && !anyToken(u.location, locIn)) return 'loc_in';
      if (locOut.length && anyToken(u.location, locOut)) return 'loc_out';
      if (s.excludePastWinners && ctx.pastIds && ctx.pastIds.has(u.id)) return 'past';
      if (s.mustFollow) {
        const f = S.followers.has(u.id) || u.followsYou === true ? true : u.followsYou === false ? false : null;
        if (f === false) return 'not_following';
        if (f === null && !s.verifyUnknownFollow) return 'follow_unknown';
        r.followUnknown = f === null;
      }
      return null;
    }

    const all = [];
    const entrants = [];
    const removed = {};
    let unknownFollow = 0;
    for (const r of byUser.values()) {
      const u = S.users.get(r.id);
      const reason = check(r, u);
      const tickets = s.bonusEntries ? Math.max(1, enabled.filter((k) => r.did[k]).length) : 1;
      const e = { user: u || { id: r.id, handle: '?' }, did: r.did, texts: r.texts, tickets, reason, followUnknown: !!r.followUnknown };
      all.push(e);
      if (reason) removed[reason] = (removed[reason] || 0) + 1;
      else {
        entrants.push(e);
        if (e.followUnknown) unknownFollow++;
      }
    }
    return { all, entrants, removed, total: byUser.size, unknownFollow, tickets: entrants.reduce((a, e) => a + e.tickets, 0) };
  };

  // Unbiased random integer in [0, n) using the Web Crypto API.
  GW.randInt = function (n) {
    const limit = Math.floor(0x100000000 / n) * n;
    const a = new Uint32Array(1);
    do crypto.getRandomValues(a);
    while (a[0] >= limit);
    return a[0] % n;
  };

  // Index of a ticket-weighted random pick.
  GW.pickIndex = function (pool) {
    const total = pool.reduce((a, e) => a + (e.tickets || 1), 0);
    let r = GW.randInt(total);
    for (let i = 0; i < pool.length; i++) {
      r -= pool[i].tickets || 1;
      if (r < 0) return i;
    }
    return pool.length - 1;
  };

  if (typeof module !== 'undefined') module.exports = GW;
})(typeof globalThis !== 'undefined' ? globalThis : this);
