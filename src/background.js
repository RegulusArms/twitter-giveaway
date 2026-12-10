const MATCH = /^https:\/\/(x|twitter)\.com\//;
const CONTENT_FILES = ['src/parse.js', 'src/rules.js', 'src/session.js', 'src/ui-css.js', 'src/content.js'];
const WHEEL_URL = chrome.runtime.getURL('wheel.html');

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab.id) return;
  if (!MATCH.test(tab.url || '')) {
    // Not on Twitter: open the wheel if a giveaway exists, otherwise Twitter.
    const { gw_session } = await chrome.storage.local.get('gw_session');
    if (gw_session && gw_session.tweetId) return openWheel(tab);
    chrome.tabs.create({ url: 'https://x.com/home' });
    return;
  }
  try {
    await chrome.tabs.sendMessage(tab.id, { type: 'gw-toggle' });
  } catch (_) {
    // Tab was open before the extension was installed: inject now.
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['src/inject.js'], world: 'MAIN' });
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: CONTENT_FILES });
    await chrome.tabs.sendMessage(tab.id, { type: 'gw-toggle' });
  }
});

// The wheel opens as a normal web page served by Docker (see
// docker-compose.yml) when that's running, else as the extension's own page.
const WEB_WHEEL = 'http://localhost:8787/';
async function webWheelUp() {
  try {
    const r = await fetch(WEB_WHEEL, { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(800) });
    return r.ok;
  } catch (_) {
    return false;
  }
}

async function openWheel(fromTab) {
  const focus = async (tabId) => {
    const t = await chrome.tabs.update(tabId, { active: true });
    await chrome.windows.update(t.windowId, { focused: true });
  };
  // Re-use an open wheel tab if there is one.
  const [web] = await chrome.tabs.query({ url: [WEB_WHEEL + '*', 'http://127.0.0.1:8787/*'] });
  if (web) return focus(web.id);
  const ctxs = chrome.runtime.getContexts ? await chrome.runtime.getContexts({ contextTypes: ['TAB'], documentUrls: [WHEEL_URL] }) : [];
  const existing = ctxs.find((c) => c.tabId >= 0);
  if (existing) return focus(existing.tabId);
  const url = (await webWheelUp()) ? WEB_WHEEL : WHEEL_URL;
  await chrome.tabs.create({ url, index: fromTab ? fromTab.index + 1 : undefined, openerTabId: fromTab ? fromTab.id : undefined });
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg) return;
  if (msg.type === 'gw-open-wheel' && sender.tab) {
    openWheel(sender.tab).then(() => reply({ ok: true }), () => reply({ ok: false }));
    return true;
  }
});
