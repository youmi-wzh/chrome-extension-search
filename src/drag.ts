/** Move only the extension host; never modify the underlying page or its scroll. */
export function makeDraggable(host: HTMLElement, header: HTMLElement): () => void {
  const listeners = new AbortController();
  const eventOptions = { signal: listeners.signal };
  let drag: { id: number; offsetX: number; offsetY: number } | undefined;
  let positioned = false;
  const isControl = (target: EventTarget | null) => target instanceof Element && !!target.closest('button, input, select, textarea, a, label, [contenteditable]');
  function bounds() {
    const viewport = window.visualViewport;
    return {
      left: viewport?.offsetLeft ?? 0, top: viewport?.offsetTop ?? 0,
      width: viewport?.width ?? document.documentElement.clientWidth,
      height: viewport?.height ?? document.documentElement.clientHeight
    };
  }
  function moveTo(x: number, y: number) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const box = host.getBoundingClientRect(), view = bounds();
    const left = view.left + 8, top = view.top + 8;
    const maxLeft = Math.max(left, view.left + view.width - box.width - 8);
    const maxTop = Math.max(top, view.top + view.height - box.height - 8);
    host.style.setProperty('left', `${Math.min(maxLeft, Math.max(left, x))}px`, 'important');
    host.style.setProperty('top', `${Math.min(maxTop, Math.max(top, y))}px`, 'important');
    host.style.setProperty('right', 'auto', 'important');
    positioned = true;
  }
  function keepInView() {
    const box = host.getBoundingClientRect(), view = bounds();
    if (positioned || box.left < view.left || box.top < view.top || box.right > view.left + view.width || box.bottom > view.top + view.height) moveTo(box.left, box.top);
  }
  function reset() {
    stopDrag(); positioned = false;
    host.style.removeProperty('left'); host.style.setProperty('right', '16px', 'important'); host.style.setProperty('top', '16px', 'important');
    keepInView();
  }
  function stopDrag() {
    const previous = drag; drag = undefined; header.classList.remove('dragging');
    if (previous && header.hasPointerCapture(previous.id)) {
      try { header.releasePointerCapture(previous.id); }
      catch { /* The pointer or host can disappear while the panel closes. */ }
    }
  }
  header.addEventListener('pointerdown', (event) => {
    if (drag || !event.isPrimary || event.button !== 0 || isControl(event.target) || !Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return;
    const box = host.getBoundingClientRect();
    try { header.setPointerCapture(event.pointerId); }
    catch { return; } // A synthetic or already-cancelled pointer cannot start a drag.
    drag = { id: event.pointerId, offsetX: event.clientX - box.left, offsetY: event.clientY - box.top };
    header.classList.add('dragging'); event.preventDefault();
  }, eventOptions);
  header.addEventListener('pointermove', (event) => {
    if (drag?.id !== event.pointerId) return;
    moveTo(event.clientX - drag.offsetX, event.clientY - drag.offsetY);
  }, eventOptions);
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    header.addEventListener(type, (event) => { if (drag?.id === event.pointerId) stopDrag(); }, eventOptions);
  }
  header.addEventListener('dblclick', (event) => { if (!isControl(event.target)) { event.preventDefault(); reset(); } }, eventOptions);
  header.addEventListener('keydown', (event) => {
    if (event.target !== header || event.altKey || event.ctrlKey || event.metaKey) return;
    const step = event.shiftKey ? 40 : 10, box = host.getBoundingClientRect();
    if (event.key === 'Home') reset();
    else if (event.key === 'ArrowLeft') moveTo(box.left - step, box.top);
    else if (event.key === 'ArrowRight') moveTo(box.left + step, box.top);
    else if (event.key === 'ArrowUp') moveTo(box.left, box.top - step);
    else if (event.key === 'ArrowDown') moveTo(box.left, box.top + step);
    else return;
    event.preventDefault(); event.stopPropagation();
  }, eventOptions);
  window.addEventListener('resize', keepInView, eventOptions);
  window.visualViewport?.addEventListener('resize', keepInView, eventOptions);
  window.visualViewport?.addEventListener('scroll', keepInView, eventOptions);
  const observer = new ResizeObserver(keepInView); observer.observe(host);
  return () => { listeners.abort(); observer.disconnect(); stopDrag(); };
}
