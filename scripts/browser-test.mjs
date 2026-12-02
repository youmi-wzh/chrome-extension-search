import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, mkdtemp, rm, access } from 'node:fs/promises';
import { tmpdir, homedir } from 'node:os';
import { resolve, join } from 'node:path';
import assert from 'node:assert/strict';

const root = resolve(import.meta.dirname, '..');
const fixture = await readFile(join(root, 'fixtures/demo.html'));
const server = createServer((request, response) => {
  response.setHeader('Content-Type', 'text/html; charset=utf-8');
  if (request.url === '/strict') response.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'none'; style-src 'unsafe-inline'; frame-src 'self'");
  response.end(fixture);
});
await new Promise((done, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', done); });
const profile = await mkdtemp(join(tmpdir(), 'regex-find-browser-'));
const extension = join(root, 'dist');
const manifest = JSON.parse(await readFile(join(extension, 'manifest.json'), 'utf8'));
assert.deepEqual(manifest.permissions, ['activeTab', 'scripting', 'storage']);
assert.equal(manifest.host_permissions, undefined);
const cachedBrowser = join(homedir(), 'Library/Caches/ms-playwright/chromium-1217/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing');
let executablePath = process.env.CHROMIUM_PATH;
if (!executablePath) { try { await access(cachedBrowser); executablePath = cachedBrowser; } catch { /* Use Playwright's configured browser. */ } }
let context;
const checks = [];
try {
  context = await chromium.launchPersistentContext(profile, {
    headless: true, channel: executablePath ? undefined : 'chromium', executablePath,
    args: ['--enable-unsafe-extension-debugging', '--no-proxy-server', '--host-resolver-rules=MAP regex-find.test 127.0.0.1', `--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
    viewport: { width: 1280, height: 900 }
  });
  const errors = [];
  context.on('weberror', (error) => errors.push(error.error().message));
  let serviceWorker = context.serviceWorkers()[0];
  if (!serviceWorker) serviceWorker = await context.waitForEvent('serviceworker');
  assert.equal(await serviceWorker.evaluate(() => chrome.action.onClicked.hasListeners()), true);
  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  const browserCDP = await context.browser().newBrowserCDPSession();
  const extensionId = new URL(serviceWorker.url()).host;
  const activate = async () => {
    const { targetInfos } = await browserCDP.send('Target.getTargets', { filter: [{ type: 'tab', exclude: false }] });
    const target = targetInfos.find((item) => item.url === page.url());
    assert.ok(target, 'Fixture tab target must exist');
    await browserCDP.send('Extensions.triggerAction', { id: extensionId, targetId: target.targetId });
  };
  await activate();
  try { await page.locator('[data-regex-find="toolbar"]').waitFor({ timeout: 5_000 }); }
  catch (error) {
    console.error(JSON.stringify(await serviceWorker.evaluate(async () => {
      const tabs = await chrome.tabs.query({});
      return Promise.all(tabs.map(async (tab) => {
        let state;
        if (tab.url?.startsWith('http://127.0.0.1:')) state = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => ({ body: !!document.body, highlights: 'highlights' in CSS, host: !!document.querySelector('[data-regex-find]'), open: !!window.__regexFindOpen }) });
        return { id: tab.id, url: tab.url, badge: await chrome.action.getBadgeText({ tabId: tab.id }), title: await chrome.action.getTitle({ tabId: tab.id }), state };
      }));
    }), null, 2));
    throw error;
  }
  const toolbar = page.locator('[data-regex-find="toolbar"]');
  const input = toolbar.getByRole('textbox');
  const status = toolbar.getByRole('status');
  const count = toolbar.locator('.count');
  const themeSelect = toolbar.getByRole('combobox', { name: '主题配色' });
  const waitTheme = async (id) => {
    await toolbar.locator(`.panel[data-theme="${id}"]`).waitFor();
    assert.equal(await themeSelect.inputValue(), id);
  };
  const captureScreenshot = async (name) => {
    await mkdir(join(root, 'test-results'), { recursive: true });
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    const cdp = await context.newCDPSession(page);
    const capture = await cdp.send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(root, 'test-results', name), Buffer.from(capture.data, 'base64'));
    await cdp.detach();
  };
  const waitCount = async (text) => {
    await count.filter({ hasText: text }).waitFor({ timeout: 10_000 });
    assert.equal(await count.textContent(), text);
  };
  await input.fill('hello'); await waitCount('1 / 3');
  checks.push('activation, engine iframe and Worker, case-insensitive search');
  await waitTheme('default');
  const palettes = [];
  for (const id of ['default', 'fresh', 'dark', 'classic', 'sand']) {
    await themeSelect.selectOption(id); await waitTheme(id); await waitCount('1 / 3');
    assert.equal(await input.inputValue(), 'hello');
    palettes.push(await toolbar.locator('.panel').evaluate((node) => getComputedStyle(node).backgroundColor));
    const colors = await toolbar.locator('.panel').evaluate((node) => ({ match: node.style.getPropertyValue('--rf-match'), current: node.style.getPropertyValue('--rf-current') }));
    const highlightCSS = await page.evaluate(() => [...document.adoptedStyleSheets].flatMap((sheet) => [...sheet.cssRules].map((rule) => rule.cssText)).filter((rule) => rule.includes('::highlight(regex-find-')).join('\n'));
    assert.ok(highlightCSS.includes(colors.match) || highlightCSS.includes(`rgb(${parseInt(colors.match.slice(1, 3), 16)}, ${parseInt(colors.match.slice(3, 5), 16)}, ${parseInt(colors.match.slice(5, 7), 16)})`));
    assert.ok(highlightCSS.includes(colors.current) || highlightCSS.includes(`rgb(${parseInt(colors.current.slice(1, 3), 16)}, ${parseInt(colors.current.slice(3, 5), 16)}, ${parseInt(colors.current.slice(5, 7), 16)})`));
    await captureScreenshot(`theme-${id}.png`);
  }
  assert.equal(new Set(palettes).size, 5);
  checks.push('five distinct themes, coordinated highlights, preserved query and matches');
  await input.press('Escape'); await toolbar.waitFor({ state: 'detached' });
  await activate(); await waitTheme('sand');
  const savedTheme = await serviceWorker.evaluate(async () => (await chrome.storage.local.get('theme')).theme);
  assert.equal(savedTheme, 'sand');
  checks.push('theme preference survives closing and reopening');
  // Same stored preference is picked up by another tab after activation.
  const secondPage = await context.newPage(); await secondPage.goto(page.url());
  // Reuse the same URL but make the target unambiguous for the real action.
  await secondPage.goto(page.url() + '?theme-tab');
  const { targetInfos: uniqueTargets } = await browserCDP.send('Target.getTargets', { filter: [{ type: 'tab', exclude: false }] });
  await browserCDP.send('Extensions.triggerAction', { id: extensionId, targetId: uniqueTargets.find((item) => item.url === secondPage.url()).targetId });
  const secondToolbar = secondPage.locator('[data-regex-find="toolbar"]');
  await secondToolbar.locator('.panel[data-theme="sand"]').waitFor();
  await secondToolbar.getByRole('combobox', { name: '主题配色' }).selectOption('fresh');
  await waitTheme('fresh');
  await secondPage.close();
  checks.push('theme preference shared and updated across tabs');
  await themeSelect.selectOption('default'); await waitTheme('default');
  await input.fill('hello'); await waitCount('1 / 3');
  await page.setViewportSize({ width: 360, height: 780 });
  assert.ok(await toolbar.locator('.panel').evaluate((node) => { const box = node.getBoundingClientRect(); return box.left >= 0 && box.right <= innerWidth; }));
  await captureScreenshot('theme-mobile.png');
  await page.setViewportSize({ width: 1280, height: 900 });
  checks.push('theme selector fits narrow viewport');
  await input.press('Enter'); await waitCount('2 / 3');
  await input.press('Shift+Enter'); await waitCount('1 / 3');
  await input.press('Shift+Enter'); await waitCount('3 / 3');
  checks.push('Enter / Shift+Enter navigation and wraparound');
  await toolbar.getByRole('button', { name: '区分大小写', exact: true }).click();
  await waitCount('1 / 1');
  checks.push('case-sensitive search');
  await toolbar.getByRole('button', { name: '区分大小写', exact: true }).click();
  await input.fill('crossnodematch'); await waitCount('1 / 2');
  const crossText = await page.evaluate(() => [...CSS.highlights.values()].flatMap((highlight) => [...highlight].map((range) => range.toString())));
  assert.ok(crossText.includes('crossnodematch'));
  checks.push('DOM range highlighting across inline elements');
  await toolbar.getByRole('button', { name: '正则表达式', exact: true }).click();
  await input.fill('ORDER-\\d{4}'); await waitCount('1 / 4');
  checks.push('regex matching');
  await input.fill('['); await status.filter({ hasText: '语法有误' }).waitFor();
  checks.push('invalid regex error');
  await input.fill('(?=.)'); await status.filter({ hasText: '零长度' }).waitFor();
  await waitCount('0 / 0'); checks.push('zero-length regex handling');
  await toolbar.getByRole('button', { name: '正则表达式', exact: true }).click();
  for (const text of ['hidden-sentinel', 'textarea-sentinel', 'editable-sentinel', 'collapsed-sentinel']) {
    await input.fill(text); await status.filter({ hasText: '未找到' }).waitFor(); await waitCount('0 / 0');
  }
  checks.push('hidden and editable content excluded');
  await page.getByText('折叠内容', { exact: true }).click();
  await waitCount('1 / 1');
  checks.push('expanded details reindexed');
  await input.fill('no-match'); await status.filter({ hasText: '未找到' }).waitFor();
  await input.dispatchEvent('compositionstart');
  await input.fill('中文搜索');
  await input.dispatchEvent('compositionend');
  await waitCount('1 / 1');
  checks.push('IME composition completion');
  await input.fill('DYNAMIC-2026'); await status.filter({ hasText: '未找到' }).waitFor();
  await page.getByRole('button', { name: '添加动态内容' }).click(); await waitCount('1 / 1');
  checks.push('MutationObserver refresh');
  await input.fill('bottom-scroll-target'); await waitCount('1 / 1');
  assert.ok(await page.locator('#bottom-sample').evaluate((node) => { const rect = node.getBoundingClientRect(); return rect.top >= 0 && rect.bottom <= innerHeight; }));
  await input.fill('nested-scroll-target'); await waitCount('1 / 1');
  assert.ok(await page.locator('.scroll-box').evaluate((node) => node.scrollTop > 0));
  checks.push('page and nested-container scroll');
  // A truly pathological expression must be stopped outside the page thread.
  await page.evaluate(() => { const p = document.createElement('p'); p.id = 'pathological'; p.textContent = 'a'.repeat(100_000) + '!'; document.body.append(p); });
  await toolbar.getByRole('button', { name: '正则表达式', exact: true }).click();
  await input.fill('(a+)+$'); await status.filter({ hasText: '执行超时' }).waitFor({ timeout: 15_000 });
  assert.equal(await page.evaluate(() => 2 + 2), 4);
  await input.fill('ORDER-\\d{4}'); await waitCount('1 / 4');
  checks.push('catastrophic backtracking timeout and recovery');
  await page.locator('#pathological').evaluate((node) => node.remove());
  await page.evaluate(() => { const p = document.createElement('p'); p.id = 'limit'; p.textContent = '限'.repeat(5001); document.body.append(p); });
  await input.fill('限'); await waitCount('1 / 5000+');
  await status.filter({ hasText: '5,000' }).waitFor();
  checks.push('5,000-match cap');
  await page.locator('#limit').evaluate((node) => node.remove());
  await input.fill('ORDER-\\d{4}'); await waitCount('1 / 4');
  await page.evaluate(() => scrollTo(0, 0));
  // Capture through CDP so screenshot caret styles do not trigger page observers.
  await status.filter({ hasText: 'Enter 下一项' }).waitFor();
  await captureScreenshot('regex-find.png');
  await activate(); assert.equal(await toolbar.count(), 1);
  await input.press('Escape'); await toolbar.waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => [...CSS.highlights.keys()].filter((key) => key.startsWith('regex-find-')).length), 0);
  await activate(); await input.waitFor(); await input.fill('hello'); await waitCount('1 / 3');
  checks.push('repeat activation, Escape cleanup and reopening');
  await page.waitForTimeout(33_000);
  await input.fill('crossnodematch'); await waitCount('1 / 2');
  checks.push('service-worker relay remains usable after idle timeout');
  // Verify behavior with a restrictive page CSP.
  await page.goto(`http://127.0.0.1:${server.address().port}/strict`); await activate();
  await input.fill('hello'); await waitCount('1 / 3');
  checks.push('restrictive page CSP compatibility');
  await page.goto(`http://regex-find.test:${server.address().port}`); await activate();
  assert.equal(await page.evaluate(() => window.isSecureContext), false);
  await input.fill('hello'); await waitCount('1 / 3');
  checks.push('ordinary insecure HTTP page compatibility');
  await serviceWorker.evaluate(() => chrome.storage.local.set({ theme: 'invalid-theme; color:red' }));
  await waitTheme('default');
  await input.press('Escape'); await toolbar.waitFor({ state: 'detached' });
  await activate(); await waitTheme('default');
  await serviceWorker.evaluate(() => chrome.storage.local.remove('theme'));
  checks.push('invalid stored preference safely falls back to default');
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ passed: checks, uncaughtErrors: errors, screenshot: 'test-results/regex-find.png' }, null, 2));
} finally {
  await context?.close(); server.close(); await rm(profile, { recursive: true, force: true });
}
