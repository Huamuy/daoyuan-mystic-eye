import { isDaoyuanCardActive, sidecarVocabulary } from './s012Protocol.js';
import { hasWindow, recentInputs, sameInput, seedWindow } from './sidecarReadCache.js';

// Overlap a large cold parse with host startup. No UI path waits for a worker.
// The normal synchronous parser remains authoritative if it gets there first.
export function warmSidecars(getContext, WorkerClass = globalThis.Worker) {
  const ctx = getContext();
  const chat = ctx?.chat;
  if (!WorkerClass || !Array.isArray(chat) || !isDaoyuanCardActive(ctx) ||
      hasWindow(chat) || typeof structuredClone !== 'function') return null;
  const chatId = ctx.chatId;
  const last = chat.length - 1;
  const start = Math.max(0, last - 60);
  const inputs = recentInputs(chat, start, last);
  const size = inputs.reduce((sum, row) => sum + row.text.length, 0);
  // Bounds are UTF-16 code units. Avoid starting the module graph for short
  // conversations or duplicating unusually large inputs on low-memory phones.
  if (inputs.length < 8 || size < 256 * 1024 || size > 2 * 1024 * 1024) return null;
  const vocabulary = sidecarVocabulary();
  let worker, timeout;
  function stop() {
    clearTimeout(timeout);
    worker?.terminate();
    worker = null;
  }
  function failed() {
    stop();
    console.warn('[浮生命晷] 后台预解析不可用，继续按需解析。');
  }
  try {
    worker = new WorkerClass(new URL('./sidecarWorker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      if (!worker) return;
      stop();
      const live = getContext();
      if (live?.chat !== chat || live.chatId !== chatId || !isDaoyuanCardActive(live) ||
          chat.length !== last + 1 || hasWindow(chat) || !Array.isArray(data) ||
          JSON.stringify(sidecarVocabulary()) !== JSON.stringify(vocabulary)) return;
      const current = recentInputs(chat, start, last);
      if (current.length !== inputs.length || !current.every((row, i) => sameInput(row, inputs[i]))) return;
      seedWindow(chat, vocabulary, inputs, data);
    };
    worker.onerror = worker.onmessageerror = failed;
    timeout = setTimeout(stop, 4000);
    worker.postMessage({ vocabulary, rows: inputs.map(({ text, heroName }) => ({ text, heroName })) });
    return stop;
  } catch {
    failed();
    return null;
  }
}
