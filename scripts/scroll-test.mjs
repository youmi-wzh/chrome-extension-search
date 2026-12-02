import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { access, mkdtemp, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';

const target = '--zoom-color-bg-default';
const liveURL = 'https://vueui.zoomdev.us/vue3/zh-CN/guide/color-variables.html';
// Scroll-spy styling and changing text reproduce documentation-site mutations.
const fixture = `<!doctype html><html><head><meta charset="utf-8"><style>
body { margin: 0; font: 18px sans-serif; } header { position: fixed; top: 0; background: white; }
section { height: 1000px; padding: 180px 60px; } .scrolled { border-bottom: 1px solid gray; }
</style></head><body><header id="progress">Scroll position: 0</header>
<main><section id="one">${target}</section><section id="two">${target}</section><section id="three">${target}</section></main>
<script>addEventListener('scroll', () => {
const header = document.getElementById('progress');
header.classList.toggle('scrolled', scrollY > 50);
header.style.opacity = scrollY > 50 ? '0.95' : '1';
header.textContent = 'Scroll position: ' + Math.round(scrollY);
});</script></body></html>`;
const server = createServer((_request, response) => { response.setHeader('Content-Type', 'text/html; charset=utf-8'); response.end(fixture); });
await new Promise((done, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', done); });
const profile = await mkdtemp(join(tmpdir(), 'regex-find-scroll-'));
const root = resolve(import.meta.dirname, '..');
const extension = join(root, 'dist');
const cached = join(homedir(), 'Library/Caches/ms-playwright/chromium-1217/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing');
let executablePath = process.env.CHROMIUM_PATH;
if (!executablePath) { try { await access(cached); executablePath = cached; } catch { /* Use installed Playwright Chromium. */ } }
let context;
try {
  context = await chromium.launchPersistentContext(profile, {
    headless: true, executablePath, channel: executablePath ? undefined : 'chromium',
    args: ['--enable-unsafe-extension-debugging', `--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
    viewport: { width: 1280, height: 900 }
  });
  const errors = [];
  context.on('weberror', (error) => errors.push(error.error().message));
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
  assert.equal(await worker.evaluate(() => chrome.action.onClicked.hasListeners()), true);
  const browserCDP = await context.browser().newBrowserCDPSession();
  const id = new URL(worker.url()).host;
  const page = await context.newPage();
  const toolbar = page.locator('[data-regex-find="toolbar"]');
  const input = toolbar.getByRole('textbox');
  const count = toolbar.locator('.count');
  const activate = async () => {
    const { targetInfos } = await browserCDP.send('Target.getTargets', { filter: [{ type: 'tab', exclude: false }] });
    const tab = targetInfos.find((item) => item.url === page.url());
    assert.ok(tab);
    await browserCDP.send('Extensions.triggerAction', { id, targetId: tab.targetId });
    await input.waitFor();
  };
  const settledCount = async () => {
    await page.waitForFunction(() => {
      const count = document.querySelector('[data-regex-find]')?.shadowRoot?.querySelector('.count')?.textContent;
      return !!count && /^[1-9]\d* \/ [1-9]\d*\+?$/.test(count);
    }, undefined, { timeout: 15_000 });
    return count.textContent();
  };
  const assertFreeScroll = async (label) => {
    await input.fill(target); await settledCount();
    await toolbar.getByRole('button', { name: '下一个匹配 (Enter)', exact: true }).click();
    const beforeCount = await count.textContent();
    assert.ok(beforeCount.startsWith('2 / '), 'Second match selected');
    await page.mouse.move(1000, 700); await page.mouse.wheel(0, 600);
    await page.waitForTimeout(120);
    const intended = await page.evaluate(() => scrollY);
    await page.waitForTimeout(1800);
    const after = await page.evaluate(() => scrollY);
    assert.ok(Math.abs(after - intended) < 5, `${label}: background refresh moved scroll from ${intended} to ${after}`);
    assert.equal(await count.textContent(), beforeCount, `${label}: background refresh reset selected match`);
    // Explicit navigation must still bring the next result into view.
    await input.press('Enter');
    assert.ok((await count.textContent()).startsWith('3 / '));
    console.log(`${label}: wheel scroll and selected match preserved; explicit navigation still works`);
  };
  if (!process.argv.includes('--live-only')) {
    await page.goto(`http://127.0.0.1:${server.address().port}`); await activate();
    await assertFreeScroll('Local scroll-spy fixture');
    // Current match should follow its live DOM Range if new results appear above it.
    await page.evaluate((target) => { const p = document.createElement('p'); p.textContent = target; p.id = 'inserted'; document.querySelector('main').prepend(p); }, target);
    await count.filter({ hasText: '4 / 4' }).waitFor();
    const selected = await page.evaluate(() => [...CSS.highlights].find(([name]) => name.startsWith('regex-find-current-'))?.[1].values().next().value.startContainer.parentElement.id);
    assert.equal(selected, 'three');
    await page.locator('#inserted').evaluate((node) => node.remove());
    await count.filter({ hasText: '3 / 3' }).waitFor();
    console.log('DOM insertion/removal: selected match identity preserved');
  }
  if (process.argv.includes('--live') || process.argv.includes('--live-only')) {
    await page.goto(liveURL, { waitUntil: 'networkidle', timeout: 45_000 }); await activate();
    await assertFreeScroll('User-provided Vue UI page');
  }
  assert.deepEqual(errors, []);
} finally {
  await context?.close(); server.close(); await rm(profile, { recursive: true, force: true });
}
