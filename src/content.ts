import css from './toolbar.css?raw';
import { engineMessageSchema, MAX_QUERY, type Options, type SearchResult } from './protocol';
import { indexText, rangeForMatch, type TextIndex } from './text-index';
import { resolveTheme, themeIdSchema, themes, THEME_STORAGE_KEY, type ThemeId } from './themes';
import { makeDraggable } from './drag';

type ActiveWindow = Window & { __regexFindOpen?: () => void };
const activeWindow = window as ActiveWindow;
if (activeWindow.__regexFindOpen) activeWindow.__regexFindOpen();
else openToolbar();

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag); node.className = className; node.textContent = text; return node;
}

function openToolbar() {
  if (!document.body || !('highlights' in CSS)) return;
  const previousFocus = document.activeElement;
  const host = element('div');
  host.dataset.regexFind = 'toolbar';
  host.style.cssText = 'all:initial!important;display:block!important;position:fixed!important;top:16px!important;right:16px!important;z-index:2147483647!important;';
  const shadow = host.attachShadow({ mode: 'open' });
  const uiSheet = new CSSStyleSheet(); uiSheet.replaceSync(css); shadow.adoptedStyleSheets = [uiSheet];
  const highlightSheet = new CSSStyleSheet();
  // Unique names avoid overwriting highlights installed by the website or another extension.
  // getRandomValues also works on ordinary HTTP pages, unlike randomUUID.
  const suffix = [...crypto.getRandomValues(new Uint32Array(4))].map((value) => value.toString(16).padStart(8, '0')).join('');
  const allName = `regex-find-all-${suffix}`, currentName = `regex-find-current-${suffix}`;
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, highlightSheet];
  const panel = element('section', 'panel');
  panel.setAttribute('role', 'search'); panel.setAttribute('aria-label', 'Regex Find 网页搜索');
  const header = element('div', 'header');
  header.tabIndex = 0; header.setAttribute('role', 'group');
  header.setAttribute('aria-label', '移动搜索面板：拖动标题栏或使用方向键，Home 复位');
  header.title = '按住标题栏拖动 · 双击复位 · 聚焦后可用方向键移动';
  const themeLabel = element('label', 'theme-picker');
  const themeSelect = element('select'); themeSelect.setAttribute('aria-label', '主题配色');
  for (const [id, theme] of Object.entries(themes)) {
    const option = element('option', '', theme.label); option.value = id; themeSelect.append(option);
  }
  themeLabel.append(element('span', 'theme-dot'), themeSelect);
  const themeFeedback = element('span', 'sr-only'); themeFeedback.setAttribute('aria-live', 'polite');
  header.append(element('span', 'brand', '[.*] REGEX FIND'), element('span', 'label', '网页正则搜索'), element('span', 'shortcut', 'Enter 下一项 · Esc 关闭'), themeLabel, themeFeedback);
  const row = element('div', 'row'), field = element('div', 'field');
  const input = element('input'); input.type = 'text'; input.maxLength = MAX_QUERY;
  input.placeholder = '搜索文字或正则表达式…'; input.setAttribute('aria-label', '搜索文字或正则表达式');
  input.autocomplete = 'off'; input.spellcheck = false; input.setAttribute('autocapitalize', 'off');
  function button(label: string, text: string, action: () => void) {
    const node = element('button', '', text); node.type = 'button'; node.title = label; node.setAttribute('aria-label', label);
    node.addEventListener('click', action); return node;
  }
  let options: Options = { query: '', regex: false, caseSensitive: false };
  const regex = button('正则表达式', '.*', () => { options.regex = !options.regex; regex.setAttribute('aria-pressed', String(options.regex)); schedule(); input.focus(); });
  const caseButton = button('区分大小写', 'Aa', () => { options.caseSensitive = !options.caseSensitive; caseButton.setAttribute('aria-pressed', String(options.caseSensitive)); schedule(); input.focus(); });
  regex.setAttribute('aria-pressed', 'false'); caseButton.setAttribute('aria-pressed', 'false');
  const count = element('span', 'count', '0 / 0'); count.setAttribute('aria-live', 'polite');
  const prev = button('上一个匹配 (Shift + Enter)', '↑', () => navigate(-1));
  const next = button('下一个匹配 (Enter)', '↓', () => navigate(1));
  const closeButton = button('关闭搜索 (Esc)', '×', close); closeButton.className = 'close';
  prev.disabled = next.disabled = true;
  field.append(input, regex, caseButton); row.append(field, count, prev, next, closeButton);
  const footer = element('div', 'footer'), status = element('span', 'status', '支持普通文本与 JavaScript 正则表达式');
  status.setAttribute('role', 'status');
  footer.append(status, element('span', 'local', '● 仅本地处理'));
  panel.append(header, row, footer); shadow.append(panel);
  const port = chrome.runtime.connect({ name: 'regex-find-page' });
  const engine = element('iframe'); engine.src = chrome.runtime.getURL('engine.html');
  engine.hidden = true; engine.setAttribute('aria-hidden', 'true'); engine.tabIndex = -1;
  shadow.append(engine); document.documentElement.append(host);
  const stopDragging = makeDraggable(host, header);

  let closed = false, ready = false, revision = 0, composing = false;
  let themeRevision = 0;
  let pendingSaves = 0;
  let saveQueue = Promise.resolve();
  function applyTheme(id: ThemeId) {
    const theme = themes[id];
    themeSelect.value = id; panel.dataset.theme = id;
    panel.style.colorScheme = theme.scheme;
    host.style.setProperty('color-scheme', theme.scheme, 'important');
    for (const [key, value] of Object.entries(theme.colors)) panel.style.setProperty(`--rf-${key}`, value);
    const { match, matchText, current, currentText } = theme.colors;
    highlightSheet.replaceSync(`::highlight(${allName}) { background-color: ${match}; color: ${matchText}; } ::highlight(${currentName}) { background-color: ${current}; color: ${currentText}; text-decoration: underline; }`);
    themeSelect.title = `主题配色：${theme.label}（${theme.description}）`;
  }
  applyTheme('default');
  themeSelect.addEventListener('change', () => {
    const parsed = themeIdSchema.safeParse(themeSelect.value);
    if (!parsed.success) return;
    themeRevision++; applyTheme(parsed.data); pendingSaves++;
    themeFeedback.textContent = `已切换为${themes[parsed.data].label}主题`;
    saveQueue = saveQueue.then(async () => {
      try { await chrome.storage.local.set({ [THEME_STORAGE_KEY]: parsed.data }); }
      catch { if (!closed) themeFeedback.textContent = '主题已切换，本次未能保存偏好。'; }
      finally { pendingSaves--; }
    });
  });
  const onThemeChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (closed || area !== 'local' || !Object.hasOwn(changes, THEME_STORAGE_KEY) || pendingSaves > 0) return;
    themeRevision++; applyTheme(resolveTheme(changes[THEME_STORAGE_KEY].newValue));
  };
  chrome.storage.onChanged.addListener(onThemeChanged);
  const initialThemeRevision = themeRevision;
  void chrome.storage.local.get(THEME_STORAGE_KEY).then((stored) => {
    if (!closed && themeRevision === initialThemeRevision) applyTheme(resolveTheme(stored[THEME_STORAGE_KEY]));
  }).catch(() => { if (!closed) themeSelect.title = '主题偏好暂时无法读取，本次使用默认配色。'; });
  let timer: ReturnType<typeof setTimeout> | undefined;
  let startupTimer: ReturnType<typeof setTimeout> | undefined;
  let index: TextIndex | undefined;
  let dirty = true;
  let ranges: Range[] = [];
  let current = -1;
  let lastResult: SearchResult | undefined;
  let locateOnResult = false;
  const observer = new MutationObserver((mutations) => {
    if (!mutations.some((mutation) => mutation.target !== host && !host.contains(mutation.target))) return;
    dirty = true; schedule(250, 'refresh');
  });
  observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'style', 'hidden', 'open', 'inert', 'contenteditable'] });
  function message(text: string, error = false) { status.textContent = text; status.classList.toggle('error', error); field.classList.toggle('invalid', error); input.setAttribute('aria-invalid', String(error)); }
  function clearHighlights() {
    CSS.highlights.delete(allName); CSS.highlights.delete(currentName);
    ranges = []; current = -1; lastResult = undefined; count.textContent = '0 / 0'; prev.disabled = next.disabled = true;
  }
  function post(value: unknown) {
    try { port.postMessage(value); } catch { message('扩展已更新，请刷新网页后重新打开。', true); }
  }
  // Runtime traffic keeps the MV3 relay available while this toolbar is open.
  // Opening a port alone does not extend a service worker's idle lifetime.
  const heartbeat = setInterval(() => post({ type: 'ping' }), 20_000);
  function schedule(delay = 130, reason: 'query' | 'refresh' = 'query') {
    if (closed || composing) return;
    revision++; clearTimeout(timer); post({ type: 'cancel' });
    options = { ...options, query: input.value };
    // Scroll-spy classes, sticky headers and live counters may change on every
    // scroll. Refresh them silently; only explicit queries request navigation.
    if (reason === 'query') { locateOnResult = !!options.query; clearHighlights(); }
    if (!options.query) { message('支持普通文本与 JavaScript 正则表达式'); return; }
    if (reason === 'query') message('正在搜索…');
    const id = revision;
    timer = setTimeout(() => { void search(id).catch(() => { if (!closed && revision === id) message('无法读取页面，请重新打开搜索。', true); }); }, delay);
  }
  async function search(id: number) {
    if (!ready || closed || revision !== id) return;
    if (!index || dirty) {
      dirty = false;
      const fresh = await indexText(document.body, host, () => closed || revision !== id);
      if (closed || revision !== id) { dirty = true; return; }
      index = fresh;
    }
    post({ type: 'search', id, text: index.text, options });
  }
  function navigate(direction: number, scroll = true) {
    if (!ranges.length) return;
    current = (current + direction + ranges.length) % ranges.length;
    paintCurrent(scroll);
  }
  function paintCurrent(scroll: boolean) {
    const range = ranges[current];
    if (!range) return;
    const highlight = new Highlight(range); highlight.priority = 1; CSS.highlights.set(currentName, highlight);
    count.textContent = `${current + 1} / ${ranges.length}${lastResult?.limited ? '+' : ''}`;
    if (scroll) {
      // A match may be inside the viewport but clipped by an inner scroller.
      for (let ancestor = range.startContainer.parentElement; ancestor && ancestor !== document.body && ancestor !== document.documentElement; ancestor = ancestor.parentElement) {
        const style = getComputedStyle(ancestor), box = ancestor.getBoundingClientRect(), rect = range.getBoundingClientRect();
        const y = /auto|scroll|hidden/.test(style.overflowY) && ancestor.scrollHeight > ancestor.clientHeight && (rect.top < box.top || rect.bottom > box.bottom);
        const x = /auto|scroll|hidden/.test(style.overflowX) && ancestor.scrollWidth > ancestor.clientWidth && (rect.left < box.left || rect.right > box.right);
        if (y || x) ancestor.scrollBy({ top: y ? rect.top - box.top - ancestor.clientHeight / 2 : 0, left: x ? rect.left - box.left - ancestor.clientWidth / 2 : 0, behavior: 'instant' });
      }
      const rect = range.getBoundingClientRect();
      if (rect.top < 150 || rect.bottom > innerHeight - 60 || rect.left < 0 || rect.right > innerWidth)
        window.scrollBy({ top: rect.top - innerHeight / 2, left: rect.left < 0 || rect.right > innerWidth ? rect.left - innerWidth / 2 : 0, behavior: 'instant' });
    }
  }
  port.onMessage.addListener((raw: unknown) => {
    const parsed = engineMessageSchema.safeParse(raw);
    if (!parsed.success || closed) return;
    const result = parsed.data;
    if (result.type === 'ready') { ready = true; clearTimeout(startupTimer); schedule(0); return; }
    if (result.id !== revision || !index) return;
    const previousRange = ranges[current], previousIndex = current;
    const shouldLocate = locateOnResult;
    locateOnResult = false;
    clearHighlights();
    if (result.error) {
      message({ syntax: '正则表达式语法有误，请检查括号、转义和字符组。', timeout: '正则执行超时（1.2 秒），请简化表达式后重试。', engine: '搜索引擎无法启动，请重新打开搜索。' }[result.error], true); return;
    }
    lastResult = result;
    ranges = result.matches.flatMap(([start, end]) => { const range = rangeForMatch(index!.segments, start, end); return range ? [range] : []; });
    const allHighlight = new Highlight(); for (const range of ranges) allHighlight.add(range); CSS.highlights.set(allName, allHighlight);
    prev.disabled = next.disabled = ranges.length === 0;
    if (ranges.length) {
      // Ranges track their DOM positions as nodes are inserted or removed. Keep
      // the same match even if new matches were inserted earlier in the page.
      const preserved = previousRange && !previousRange.collapsed ? ranges.findIndex((range) =>
        range.compareBoundaryPoints(Range.START_TO_START, previousRange) === 0 &&
        range.compareBoundaryPoints(Range.END_TO_END, previousRange) === 0) : -1;
      current = shouldLocate ? 0 : preserved >= 0 ? preserved : Math.min(Math.max(previousIndex, 0), ranges.length - 1);
      paintCurrent(shouldLocate);
    }
    const notes = [];
    if (index.limited) notes.push('页面较大，仅搜索前 200 万字符 / 4 万节点');
    if (result.limited) notes.push('仅显示前 5,000 个匹配');
    if (result.zeroLength) notes.push('已跳过零长度匹配');
    message(notes.join('；') || (ranges.length ? 'Enter 下一项 · Shift + Enter 上一项' : '未找到匹配结果'));
  });
  port.onDisconnect.addListener(() => { if (!closed) { ready = false; message('搜索连接已断开，请关闭后重新打开。', true); } });
  startupTimer = setTimeout(() => { if (!ready && !closed) message('搜索引擎加载失败，页面可能限制了扩展框架。', true); }, 5_000);
  input.addEventListener('input', () => schedule());
  input.addEventListener('compositionstart', () => { composing = true; revision++; clearTimeout(timer); post({ type: 'cancel' }); });
  input.addEventListener('compositionend', () => { composing = false; schedule(); });
  const onKey = (event: KeyboardEvent) => {
    if (event.isComposing || composing) return;
    if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); close(); }
    else if ((event.key === 'Enter' && event.composedPath().includes(input)) || event.key === 'F3' || ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'g')) {
      event.preventDefault(); event.stopImmediatePropagation(); navigate(event.shiftKey ? -1 : 1);
    }
  };
  // Keep keyboard behavior within the toolbar as well as after focus returns to the page.
  shadow.addEventListener('keydown', (event) => onKey(event as KeyboardEvent));
  window.addEventListener('keydown', onKey, true);
  function close() {
    if (closed) return;
    closed = true; revision++; clearTimeout(timer); clearTimeout(startupTimer); clearInterval(heartbeat); observer.disconnect();
    stopDragging();
    post({ type: 'cancel' }); port.disconnect(); clearHighlights(); index = undefined;
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((sheet) => sheet !== highlightSheet);
    host.remove(); window.removeEventListener('keydown', onKey, true); window.removeEventListener('pagehide', close);
    chrome.storage.onChanged.removeListener(onThemeChanged);
    delete activeWindow.__regexFindOpen;
    if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus({ preventScroll: true });
  }
  window.addEventListener('pagehide', close);
  activeWindow.__regexFindOpen = () => { input.focus(); input.select(); };
  input.focus();
}
