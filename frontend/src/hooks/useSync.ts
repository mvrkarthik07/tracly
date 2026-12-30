import { useCallback, useEffect, useRef, useState } from 'react';
import { createTransaction, deleteRecurring, deleteTransaction, updateRecurring, updateTransaction } from '../api/client';
import { flushQueue, type ResultHandler } from '../db/flushQueue';
import { getQueue, type QueueItem } from '../db/offlineQueue';

// Sending and refreshing take turns: a refresh that started before a change was sent would bring back the old row.
let last: Promise<unknown> = Promise.resolve();
export const inTurn = <T>(task: () => Promise<T>): Promise<T> => {
  const run = last.then(task);
  last = run.catch(() => undefined);
  return run;
};

const api = { createTransaction, updateTransaction, deleteTransaction, updateRecurring, deleteRecurring };
type Handlers = { onResult: ResultHandler; resolveId: (localId: string) => string | undefined; onUnauthorized: () => void };

export const useSync = (enabled: boolean, handlers: Handlers) => {
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [waiting, setWaiting] = useState({ pending: 0, failed: 0, error: '' });
  const latest = useRef({ enabled, handlers }); latest.current = { enabled, handlers };
  const timer = useRef(0);
  const reload = useCallback(async () => { setQueue(await getQueue()); }, []);
  const flush = useCallback((retryNow = false): Promise<void> => inTurn(async () => {
    const active = () => latest.current.enabled;
    if (!active()) return;
    window.clearTimeout(timer.current);
    let error = '', nextAt: number | null = null;
    if (navigator.onLine) {
      const result = await flushQueue({ ...latest.current.handlers, api, active, retryNow });
      if (result.unauthorized) { latest.current.handlers.onUnauthorized(); return; }
      ({ error, nextAt } = result);
    }
    const items = await getQueue(), now = Date.now();
    setQueue(items);
    setWaiting({ error, failed: items.filter((item) => item.failed).length, pending: items.filter((item) => !item.failed && (item.sendAfter ?? 0) <= now).length });
    if (nextAt !== null && active()) { window.clearTimeout(timer.current); timer.current = window.setTimeout(() => void flush(), Math.max(0, nextAt - now) + 50); }
  }), []);
  useEffect(() => {
    if (!enabled) return;
    void flush();
    const retry = () => void flush();
    window.addEventListener('online', retry);
    const interval = window.setInterval(retry, 30_000);
    return () => { window.removeEventListener('online', retry); window.clearInterval(interval); window.clearTimeout(timer.current); };
  }, [enabled, flush]);
  return { queue, reload, flush, ...waiting };
};
