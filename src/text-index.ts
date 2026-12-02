import { MAX_NODES, MAX_TEXT } from './protocol';

export type Segment = { node: Text; start: number; end: number };
export type TextIndex = { text: string; segments: Segment[]; limited: boolean };
const excluded = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'IFRAME', 'OBJECT', 'SVG', 'CANVAS', 'INPUT', 'TEXTAREA', 'SELECT']);

/** Keep inline text contiguous; separate block elements and explicit line breaks. */
export async function indexText(root: Element, ownHost: Element, cancelled: () => boolean): Promise<TextIndex> {
  const chunks: string[] = [];
  const segments: Segment[] = [];
  let length = 0;
  let visited = 0;
  let limited = false;
  let lastWasBreak = true;
  const stack: { node: Node; exit?: boolean }[] = [{ node: root }];
  const lineBreak = () => {
    if (!lastWasBreak && length < MAX_TEXT) { chunks.push('\n'); length++; lastWasBreak = true; }
  };
  while (stack.length) {
    if (cancelled()) return { text: '', segments: [], limited: false };
    if (++visited > MAX_NODES || length >= MAX_TEXT) { limited = true; break; }
    if (visited % 500 === 0) await new Promise<void>((resolve) => setTimeout(resolve, 0));
    const item = stack.pop()!;
    if (item.exit) { lineBreak(); continue; }
    const node = item.node;
    if (node.nodeType === Node.TEXT_NODE) {
      const value = node.textContent?.slice(0, MAX_TEXT - length) ?? '';
      if (!value) continue;
      segments.push({ node: node as Text, start: length, end: length + value.length });
      chunks.push(value); length += value.length; lastWasBreak = value.endsWith('\n');
      if (value.length < (node.textContent?.length ?? 0)) limited = true;
    } else if (node instanceof Element) {
      if (node === ownHost || excluded.has(node.tagName) || node.hasAttribute('inert') || (node instanceof HTMLElement && node.isContentEditable)) continue;
      const style = getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse' || style.contentVisibility === 'hidden') continue;
      if (style.display !== 'contents' && !node.checkVisibility()) continue;
      if (node.tagName === 'BR') { lineBreak(); continue; }
      const block = !['inline', 'contents', 'inline-block', 'inline-flex', 'inline-grid'].includes(style.display);
      if (block) { lineBreak(); stack.push({ node, exit: true }); }
      const children: Node[] = [];
      for (let child = node.firstChild; child; child = child.nextSibling) {
        if (children.length + stack.length >= MAX_NODES) { limited = true; break; }
        children.push(child);
      }
      for (let i = children.length - 1; i >= 0; i--) stack.push({ node: children[i] });
    }
  }
  return { text: chunks.join(''), segments, limited };
}

export function rangeForMatch(segments: Segment[], start: number, end: number): Range | undefined {
  if (end <= start) return;
  let lo = 0, hi = segments.length;
  while (lo < hi) { const mid = (lo + hi) >>> 1; if (segments[mid].end <= start) lo = mid + 1; else hi = mid; }
  const first = segments[lo];
  lo = 0; hi = segments.length;
  while (lo < hi) { const mid = (lo + hi) >>> 1; if (segments[mid].start < end) lo = mid + 1; else hi = mid; }
  const last = segments[lo - 1];
  if (!first || !last || first.start > start || last.end < end || !first.node.isConnected || !last.node.isConnected) return;
  const startOffset = start - first.start, endOffset = end - last.start;
  if (startOffset > first.node.length || endOffset > last.node.length) return;
  const range = document.createRange();
  range.setStart(first.node, startOffset); range.setEnd(last.node, endOffset);
  return range;
}
