// Turns Twitter GraphQL payloads into plain user / tweet records.
// Handles both the older (`legacy.*`) and newer (`core.*`, `location.*`,
// `avatar.*`, `relationship_perspectives.*`) user shapes.
(function (root) {
  const GW = (root.GW = root.GW || {});

  function walk(node, visit, depth) {
    if (!node || typeof node !== 'object' || depth > 80) return;
    if (Array.isArray(node)) {
      for (const n of node) walk(n, visit, depth + 1);
      return;
    }
    visit(node);
    for (const k in node) {
      const v = node[k];
      if (v && typeof v === 'object') walk(v, visit, depth + 1);
    }
  }

  const pick = (...vals) => {
    for (const v of vals) if (v !== undefined && v !== null) return v;
    return null;
  };

  function normUser(u) {
    if (!u || u.__typename !== 'User' || !u.rest_id) return null;
    const L = u.legacy || {};
    const C = u.core || {};
    const handle = pick(C.screen_name, L.screen_name);
    if (!handle) return null;
    const avatar = pick(u.avatar && u.avatar.image_url, L.profile_image_url_https) || '';
    const rel = u.relationship_perspectives || {};
    const created = pick(C.created_at, L.created_at);
    return {
      id: String(u.rest_id),
      handle,
      name: pick(C.name, L.name) || handle,
      createdAt: created ? Date.parse(created) || null : null,
      followers: pick(L.followers_count),
      following: pick(L.friends_count),
      tweets: pick(L.statuses_count),
      location: String(pick(u.location && u.location.location, L.location) || '').trim(),
      bio: pick(u.profile_bio && u.profile_bio.description, L.description),
      avatar,
      defaultAvatar: L.default_profile_image === true || /default_profile_images/.test(avatar),
      blue: u.is_blue_verified === true,
      verified: pick(u.verification && u.verification.verified, L.verified) === true,
      protected: pick(u.privacy && u.privacy.protected, L.protected) === true,
      // true / false when Twitter tells us, null when unknown
      followsYou: pick(rel.followed_by, L.followed_by),
    };
  }

  function normTweet(t) {
    const L = t.legacy;
    if (!L) return null;
    const user = normUser(t.core && t.core.user_results && t.core.user_results.result);
    if (!user) return null;
    const full = L.full_text || '';
    const note = t.note_tweet && t.note_tweet.note_tweet_results && t.note_tweet.note_tweet_results.result;
    let text;
    if (note && note.text) text = note.text;
    else {
      const r = L.display_text_range || [0, full.length];
      text = Array.from(full).slice(r[0], r[1]).join(''); // range is in code points
    }
    const mentions = [...new Set((text.match(/@([A-Za-z0-9_]{1,15})/g) || []).map((m) => m.slice(1).toLowerCase()))];
    return {
      id: String(t.rest_id || L.id_str),
      userId: user.id,
      user,
      text,
      mentions,
      conversationId: L.conversation_id_str || null,
      inReplyTo: L.in_reply_to_status_id_str || null,
      quotedId: L.quoted_status_id_str || null,
      createdAt: L.created_at ? Date.parse(L.created_at) || null : null,
      counts: { reply: L.reply_count, retweet: L.retweet_count, like: L.favorite_count, quote: L.quote_count },
    };
  }

  GW.extract = function (data) {
    const tweets = new Map();
    const users = new Map();
    walk(data, (o) => {
      if (o.__typename === 'User') {
        const u = normUser(o);
        if (u) users.set(u.id, u);
      } else if (o.rest_id && o.legacy && o.core && o.core.user_results) {
        const t = normTweet(o);
        if (t) tweets.set(t.id, t);
      }
    }, 0);
    return { tweets: [...tweets.values()], users: [...users.values()] };
  };

  GW.parseVars = function (url, body) {
    try {
      const v = new URL(url, 'https://x.com').searchParams.get('variables');
      if (v) return JSON.parse(v) || {};
    } catch (_) {}
    try {
      if (body) return JSON.parse(body).variables || {};
    } catch (_) {}
    return {};
  };

  GW.normUser = normUser;
  if (typeof module !== 'undefined') module.exports = GW;
})(typeof globalThis !== 'undefined' ? globalThis : this);
