import { pageMessageSchema, resultSchema, type SearchResult } from './protocol';

const port = chrome.runtime.connect({ name: 'regex-find-engine' });
let worker: Worker | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
function cancel() { worker?.terminate(); worker = undefined; clearTimeout(timer); }
port.onMessage.addListener((raw: unknown) => {
  const parsed = pageMessageSchema.safeParse(raw);
  if (!parsed.success) return;
  if (parsed.data.type === 'ping') return;
  cancel();
  const request = parsed.data;
  if (request.type === 'cancel') return;
  const fail = (error: SearchResult['error']) => {
    cancel();
    port.postMessage({ type: 'result', id: request.id, matches: [], limited: false, zeroLength: false, error });
  };
  try {
    worker = new Worker(chrome.runtime.getURL('worker.js'), { type: 'module' });
    worker.onmessage = (event: MessageEvent<unknown>) => {
      const result = resultSchema.safeParse(event.data);
      if (!result.success || result.data.id !== request.id) { fail('engine'); return; }
      cancel(); port.postMessage(result.data);
    };
    worker.onerror = () => fail('engine');
    timer = setTimeout(() => fail('timeout'), 1_200);
    worker.postMessage(request);
  } catch { fail('engine'); }
});
port.onDisconnect.addListener(cancel);
window.addEventListener('pagehide', cancel);
port.postMessage({ type: 'ready' });
