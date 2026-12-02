import { engineMessageSchema, pageMessageSchema } from './protocol';

type Session = { page?: chrome.runtime.Port; engine?: chrome.runtime.Port };
const sessions = new Map<number, Session>();
chrome.runtime.onConnect.addListener((port) => {
  const tabId = port.sender?.tab?.id;
  const engine = port.name === 'regex-find-engine' && port.sender?.url === chrome.runtime.getURL('engine.html');
  const page = port.name === 'regex-find-page' && port.sender?.frameId === 0 && /^(https?:|file:)/.test(port.sender?.url ?? '');
  if (port.sender?.id !== chrome.runtime.id || tabId === undefined || (!engine && !page)) { port.disconnect(); return; }
  // An engine can only join a page explicitly activated by the user.
  if (engine && !sessions.get(tabId)?.page) { port.disconnect(); return; }
  const session = sessions.get(tabId) ?? {};
  const role = engine ? 'engine' : 'page';
  session[role]?.disconnect();
  session[role] = port;
  sessions.set(tabId, session);
  port.onMessage.addListener((raw: unknown) => {
    if (sessions.get(tabId) !== session || session[role] !== port) return;
    const message = (engine ? engineMessageSchema : pageMessageSchema).safeParse(raw);
    if (!message.success) return;
    if (message.data.type === 'ping') return;
    try { session[engine ? 'page' : 'engine']?.postMessage(message.data); }
    catch { /* The tab may have navigated between validation and delivery. */ }
  });
  port.onDisconnect.addListener(() => {
    if (session[role] !== port) return;
    delete session[role];
    if (page) { session.engine?.disconnect(); sessions.delete(tabId); }
  });
});

chrome.action.onClicked.addListener(async (tab) => {
  if (tab.id === undefined) return;
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
    await chrome.action.setBadgeText({ tabId: tab.id, text: '' });
    await chrome.action.setTitle({ tabId: tab.id, title: '打开 Regex Find' });
  } catch {
    try {
      await chrome.action.setBadgeText({ tabId: tab.id, text: '!' });
      await chrome.action.setBadgeBackgroundColor({ tabId: tab.id, color: '#b45309' });
      await chrome.action.setTitle({ tabId: tab.id, title: '此页面不允许扩展搜索，请打开普通网页后重试。' });
    } catch { /* The user may have closed the tab while activation was pending. */ }
  }
});
