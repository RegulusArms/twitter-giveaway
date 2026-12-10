# Giveaway Picker for Twitter (Brave / Chrome extension)

Pick random giveaway winners from one of your posts, with rules such as "must follow me", location, account age, keywords and tagged friends.

## Install in Brave

1. Open `brave://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and select this folder.
4. Pin the extension (puzzle icon → pin) so the 🎁 button is always visible.

## Use

1. On twitter.com / x.com, open your giveaway post on its own page (click its timestamp).
2. Click the extension icon → **Use this post**.
3. **Collect entries:** press **Scan all entry types**. The extension scrolls the replies, reposts, likes and quotes pages for you and counts entrants (shown as `found / ~total`). Press **Stop** at any time; data is saved, so you can resume later.
4. Press **🎡 Open rules & draw wheel**. A new tab opens with:
   - **Rules sidebar.** Pick what counts as an entry (Reply / Repost / Like / Quote → *Ignore*, *Counts as entry*, or *Required*) and any filters:
     - Must follow you
     - Location contains / does not contain (e.g. `USA, United States, 🇺🇸`)
     - Min. followers, min. account age, min. posts, has profile photo, has bio, verified only, no private accounts
     - Reply keywords / hashtags, min. friends tagged, only direct replies, entry deadline
     - Exclude handles, exclude winners of your past giveaways, extra tickets per extra action

     The eligible count and the reasons people were removed update as you change rules. Press **Done, show the wheel** to collapse it (**⚙ Rules** brings it back).
   - **The wheel.** Every eligible entrant is on it with their profile picture. Set **Spin length** (2 to 120 seconds) and **Winners**, then press **SPIN** (or the spacebar).
   - **Winner reveal.** The winner's big profile picture, name, handle and reply appear with confetti. Choose **Spin for next winner**, **Reroll this winner**, or **Close**.
5. Back in the Twitter panel, **Copy winners** gives you announcement text and **Export CSV** gives the full entrant list with each person's eligibility.

Collect everything before you draw. The wheel uses the entries it has and never goes back to Twitter during the draw. If the Twitter tab collects more, an **Update entries** button appears on the wheel, and nothing changes until you click it. Spin stays disabled ("Loading photos…") until every photo and name the wheel will show is ready.

## How it works / limits

- No API key or login. The extension reads the data Twitter's own web app loads while you browse (`src/inject.js`) and keeps everything in local browser storage. Nothing is sent anywhere.
- Winners are picked with `crypto.getRandomValues` (unbiased, cryptographically random) from **all** eligible entrants, weighted by tickets. The wheel then animates to land on that person. Everyone in the draw has a slice, so big giveaways make a big wheel: at rest you see the whole thing, and during a spin it zooms in on the pointer and the 5 people on each side. Drawn winners stay on the wheel with a gold 🏆 and can't be drawn again.
- **Follows you:** this uses what Twitter reports plus your followers list if you scan it in the panel (slow for big accounts, but exact). Twitter doesn't always say who follows you. Choose whether to include those unknowns; any that win are marked "follow not confirmed".
- **Location** is the free-text location on each profile, so it's only as accurate as what people typed. Matching is whole-word, so `NY` won't match "Sunnyvale".
- **Likes** are only visible on your own posts. Twitter caps how far some lists load (very large repost and like lists may stop early), and heavy scrolling can hit rate limits. If counts stall, wait a few minutes and scan again.
- If Twitter changes its site, scanning may need updating. Parsing lives in `src/parse.js`.

## Wheel as a web page (Docker)

The wheel can run as a normal web page instead of an extension tab:

```
docker compose up -d     # serves http://localhost:8787 (this computer only)
docker compose down      # stop
```

While it's running, "Open rules & draw wheel" opens `http://localhost:8787`;
otherwise the extension's own wheel tab is used. The page reaches the
giveaway data through a small content script (`src/bridge.js`) that only runs
on that address and only touches the extension's `gw_*` keys. The container
serves the files straight from this folder, so edits show up on refresh.
