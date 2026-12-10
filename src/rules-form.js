// Rules form markup + binding. Fields are bound by data-k="path.in.settings".
(function (root) {
  const GW = (root.GW = root.GW || {});

  const sel = (k, opts) => `<select data-k="${k}">${opts.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>`;
  const ACT = [['off', 'Ignore'], ['entry', 'Counts as entry'], ['required', 'Required']];

  GW.RULES_FORM = `
<div class="grid">
  <div class="sub">What counts as an entry</div>
  <label><span>Reply</span>${sel('actions.reply', ACT)}</label>
  <label><span>Repost</span>${sel('actions.repost', ACT)}</label>
  <label><span>Like</span>${sel('actions.like', ACT)}</label>
  <label><span>Quote</span>${sel('actions.quote', ACT)}</label>
  <label class="chk full"><input type="checkbox" data-k="directRepliesOnly"> Only direct replies to the post</label>
  <label class="full"><span>Entries close (replies &amp; quotes)</span><input type="datetime-local" data-k="deadline"></label>

  <div class="sub">Reply must contain</div>
  <label><span>Keywords / hashtags</span><input type="text" data-k="keywords" placeholder="#giveaway, done"></label>
  <label><span>Match</span>${sel('keywordMode', [['all', 'All keywords'], ['any', 'Any keyword']])}</label>
  <label class="full"><span>Min. friends tagged (@mentions)</span><input type="number" min="0" data-k="minMentions"></label>

  <div class="sub">Account</div>
  <label class="chk full"><input type="checkbox" data-k="mustFollow"> Must follow you</label>
  <label class="chk indent full"><input type="checkbox" data-k="verifyUnknownFollow"> Include people whose follow status is unknown</label>
  <div class="hint full" style="margin-left:24px">Twitter doesn't always say who follows you. Scan "Your followers" in the Twitter panel for exact results. Included unknowns are marked "follow not confirmed" if they win.</div>
  <label class="full"><span>Location contains any of</span><input type="text" data-k="locInclude" placeholder="USA, United States, Canada, 🇺🇸"></label>
  <label class="full"><span>Location must not contain</span><input type="text" data-k="locExclude" placeholder="e.g. UK, London"></label>
  <div class="hint full">Uses the free-text location on each profile. A blank location fails a "contains" rule.</div>
  <label><span>Min. followers</span><input type="number" min="0" data-k="minFollowers"></label>
  <label><span>Min. account age (days)</span><input type="number" min="0" data-k="minAgeDays"></label>
  <label><span>Min. posts</span><input type="number" min="0" data-k="minTweets"></label>
  <div></div>
  <label class="chk"><input type="checkbox" data-k="requireAvatar"> Has profile photo</label>
  <label class="chk"><input type="checkbox" data-k="requireBio"> Has a bio</label>
  <label class="chk"><input type="checkbox" data-k="blueOnly"> Verified only</label>
  <label class="chk"><input type="checkbox" data-k="excludeProtected"> No private accounts</label>

  <div class="sub">Other</div>
  <label class="full"><span>Exclude handles</span><textarea data-k="excludeHandles" rows="2" placeholder="@friend, @my_alt"></textarea></label>
  <label class="chk full"><input type="checkbox" data-k="excludePastWinners"> <span class="inline" data-past-label>Exclude winners of my past giveaways</span></label>
  <label class="chk full"><input type="checkbox" data-k="bonusEntries"> Extra ticket for each extra action</label>
</div>`;

  const getPath = (o, k) => k.split('.').reduce((a, p) => (a ? a[p] : undefined), o);
  const setPath = (o, k, v) => {
    const ps = k.split('.');
    const last = ps.pop();
    ps.reduce((a, p) => a[p], o)[last] = v;
  };

  GW.fillForm = (root, settings) => {
    for (const el of root.querySelectorAll('[data-k]')) {
      if (el === (root.activeElement || document.activeElement)) continue;
      const v = getPath(settings, el.dataset.k);
      if (el.type === 'checkbox') el.checked = !!v;
      else el.value = v ?? '';
    }
  };

  // Calls onChange() after updating `settings` in place.
  GW.bindForm = (root, settings, onChange) => {
    const handler = (e) => {
      const el = e.target;
      const k = el.dataset && el.dataset.k;
      if (!k) return;
      let v = el.type === 'checkbox' ? el.checked : el.value;
      if (el.type === 'number') v = Math.max(Number(el.min) || 0, Number(v) || 0);
      setPath(settings(), k, v);
      onChange(k);
    };
    root.addEventListener('input', handler);
    root.addEventListener('change', handler);
  };

  if (typeof module !== 'undefined') module.exports = GW;
})(typeof globalThis !== 'undefined' ? globalThis : this);
