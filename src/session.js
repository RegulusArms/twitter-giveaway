// Shared giveaway session format (used by the Twitter tab and the wheel tab).
(function (root) {
  const GW = (root.GW = root.GW || {});

  GW.KEYS = {
    session: 'gw_session',
    settings: 'gw_settings',
    past: 'gw_past_winners', // { tweetId: [{id, handle}] }
    winners: 'gw_winners', // { tweetId, winners: [...], rerolled: [ids] }
    pending: 'gw_pending',
    ui: 'gw_ui',
  };

  GW.blankSession = () => ({
    tweetId: null, authorHandle: null, authorId: null, myId: null, myHandle: null, target: null,
    users: new Map(), replies: new Map(), replyIds: new Set(), reposts: new Set(), likes: new Set(),
    quotes: new Map(), followers: new Set(),
  });

  GW.serializeSession = (S) => {
    const ref = new Set([...S.replies.keys(), ...S.reposts, ...S.likes, ...S.quotes.keys()]);
    return {
      v: 2, tweetId: S.tweetId, authorHandle: S.authorHandle, authorId: S.authorId,
      myId: S.myId, myHandle: S.myHandle, target: S.target,
      users: [...S.users.values()].filter((u) => ref.has(u.id) || u.id === S.authorId),
      replies: [...S.replies], replyIds: [...S.replyIds], reposts: [...S.reposts], likes: [...S.likes],
      quotes: [...S.quotes], followers: [...S.followers],
    };
  };

  GW.hydrateSession = (d) => {
    const S = GW.blankSession();
    if (!d || (d.v !== 1 && d.v !== 2)) return S;
    Object.assign(S, {
      tweetId: d.tweetId, authorHandle: d.authorHandle, authorId: d.authorId,
      myId: d.myId || null, myHandle: d.myHandle || null, target: d.target,
      users: new Map(d.users.map((u) => [u.id, u])), replies: new Map(d.replies), replyIds: new Set(d.replyIds),
      reposts: new Set(d.reposts), likes: new Set(d.likes), quotes: new Map(d.quotes), followers: new Set(d.followers),
    });
    return S;
  };

  GW.withDefaults = (val) => {
    const def = GW.DEFAULTS;
    const out = JSON.parse(JSON.stringify(def));
    for (const k in val || {}) {
      if (!(k in def)) continue;
      out[k] = def[k] && typeof def[k] === 'object' ? { ...def[k], ...val[k] } : val[k];
    }
    return out;
  };

  GW.pastIdsExcept = (past, tweetId) => {
    const ids = new Set();
    for (const [tid, ws] of Object.entries(past || {})) if (tid !== tweetId) ws.forEach((w) => ids.add(w.id));
    return ids;
  };

  GW.winnerRecord = (e, unverified) => ({
    id: e.user.id, handle: e.user.handle, name: e.user.name, avatar: e.user.avatar,
    followers: e.user.followers, location: e.user.location,
    text: (e.texts[0] && e.texts[0].text) || '', did: Object.keys(e.did), unverified: !!unverified,
  });

  // Twitter avatar URL at another size: _normal → _200x200 / _400x400
  GW.avatarAt = (url, size) => (url ? url.replace(/_normal(\.\w+)$/, `_${size}$1`) : '');

  if (typeof module !== 'undefined') module.exports = GW;
})(typeof globalThis !== 'undefined' ? globalThis : this);
