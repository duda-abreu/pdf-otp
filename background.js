const APP = chrome.runtime.getURL('app.html');
const on = async () => (await chrome.storage.local.get('enabled')).enabled !== false;
const RULE = (id, cond) => ({
  id,
  priority: 1,
  action: { type: 'redirect', redirect: { regexSubstitution: APP + '?src=\\0' } },
  condition: {
    isUrlFilterCaseSensitive: false,
    requestMethods: ['get'],
    resourceTypes: ['main_frame'],
    excludedResponseHeaders: [{ header: 'content-disposition', values: ['attachment*'] }],
    ...cond,
  },
});
let byName = false;
async function sync() {
  const active = await on();
  const addRules = active
    ? [
        RULE(1, {
          regexFilter: '^https?://.*',
          responseHeaders: [{ header: 'content-type', values: ['application/pdf*'] }],
        }),
        RULE(2, {
          regexFilter: '^https?://.*\\.pdf($|[?#].*)',
          responseHeaders: [{ header: 'content-type', values: ['application/octet-stream*'] }],
        }),
      ]
    : [];
  try {
    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: [1, 2], addRules });
    byName = false;
  } catch {
    byName = true;
  }
  await chrome.storage.session.set({ byName });
  chrome.action.setBadgeText({ text: active ? '' : 'OFF' });
}
chrome.runtime.onInstalled.addListener(() => {
  sync();
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'link', title: 'Abrir no PDF OTP', contexts: ['link'] });
    chrome.contextMenus.create({ id: 'print', title: 'Página da web para PDF', contexts: ['page'] });
  });
});
chrome.runtime.onStartup.addListener(sync);
chrome.storage.onChanged.addListener((c, a) => {
  if (a === 'local' && c.enabled) sync();
});
chrome.contextMenus.onClicked.addListener((i, tab) => {
  if (i.menuItemId === 'link') chrome.tabs.create({ url: APP + '?file=' + encodeURIComponent(i.linkUrl) });
  else
    chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => window.print() }).catch(() => {});
});
chrome.webNavigation.onBeforeNavigate.addListener(
  async (d) => {
    if (d.frameId !== 0 || !/\.pdf($|[?#])/i.test(d.url) || !(await on())) return;
    if (/^https?:/i.test(d.url) && !(await chrome.storage.session.get('byName')).byName) return;
    chrome.tabs.update(d.tabId, { url: APP + '?file=' + encodeURIComponent(d.url) });
  },
  { url: [{ schemes: ['file', 'http', 'https'] }] },
);
