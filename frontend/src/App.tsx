import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, getRecurring, getTransactionChanges, logout, type RecurringTransaction, type Transaction } from './api/client';
import { Dashboard } from './components/Dashboard';
import { LandingScreen } from './components/LandingScreen';
import { inTurn, useSync } from './hooks/useSync';
import { changesQuery, clearDashboardCache, clearLegacyData, getDashboardCache, mergeChanges, setDashboardCache, type DashboardCache } from './db/dashboardCache';
import { applyToBills, applyToTransactions, localId } from './db/offlineQueue';
import { Icon } from './components/Icon';

function InstallPrompt() {
  const [prompt, setPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  useEffect(() => { const onPrompt = (event: Event) => { event.preventDefault(); setPrompt(event as BeforeInstallPromptEvent); }; window.addEventListener('beforeinstallprompt', onPrompt); return () => window.removeEventListener('beforeinstallprompt', onPrompt); }, []);
  if (!prompt) return null;
  return <div className="install-prompt"><span>Keep tracly close.</span><button onClick={() => { void prompt.prompt(); setPrompt(null); }}>Install app</button><button className="icon-button" aria-label="Dismiss install prompt" onClick={() => setPrompt(null)}><Icon name="close" /></button></div>;
}

const empty: DashboardCache = { transactions: [], recurring: [] };
const upsert = <T extends { id: string }>(rows: T[], id: string, row?: T) => !row ? rows.filter((item) => item.id !== id) : rows.some((item) => item.id === id) ? rows.map((item) => item.id === id ? row : item) : [row, ...rows];

export default function App() {
  const [authStatus, setAuthStatus] = useState<'booting' | 'locked' | 'unlocked'>('booting');
  const [server, setServer] = useState<DashboardCache>(empty);
  const [syncing, setSyncing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const serverRef = useRef(server);
  // Goes up on every lock, so an answer that arrives afterwards is dropped.
  const session = useRef({ epoch: 0, unlocked: false });
  const updateServer = useCallback((next: DashboardCache) => {
    serverRef.current = next; setServer(next);
    if (session.current.unlocked) void setDashboardCache(next);
  }, []);
  const lock = useCallback(() => {
    session.current = { epoch: session.current.epoch + 1, unlocked: false };
    setAuthStatus('locked'); updateServer(empty); setLoadError('');
    void clearDashboardCache(); clearLegacyData();
  }, [updateServer]);
  const saveBill = useCallback((id: string, rule?: RecurringTransaction) => {
    if (session.current.unlocked) updateServer({ ...serverRef.current, recurring: upsert(serverRef.current.recurring, id, rule) });
  }, [updateServer]);
  const sync = useSync(authStatus === 'unlocked', {
    onResult: (bill: boolean, id: string, row?: Transaction | RecurringTransaction) => {
      if (bill) saveBill(id, row as RecurringTransaction | undefined);
      else if (session.current.unlocked) updateServer({ ...serverRef.current, transactions: upsert(serverRef.current.transactions, id, row as Transaction | undefined) });
    },
    resolveId: (id) => serverRef.current.transactions.find(({ clientId }) => clientId && localId(clientId) === id)?.id,
    onUnauthorized: lock,
  });
  const refresh = useCallback(() => inTurn(async () => {
    const { epoch, unlocked } = session.current;
    if (!unlocked) return;
    setSyncing(true);
    try {
      const { cursor } = serverRef.current;
      const [changes, recurring] = await Promise.all([getTransactionChanges(changesQuery(serverRef.current)), getRecurring()]);
      if (epoch !== session.current.epoch) return;
      let merged = mergeChanges(serverRef.current.transactions, cursor, changes);
      if (!merged) {
        const everything = await getTransactionChanges(null);
        if (epoch !== session.current.epoch) return;
        merged = everything.transactions;
      }
      updateServer({ transactions: merged, recurring, cursor: changes.cursor }); setLoadError('');
    } catch (error) {
      if (epoch !== session.current.epoch) return;
      if (error instanceof ApiError && error.status === 401) lock();
      else setLoadError(navigator.onLine ? 'Could not sync. Your saved data is still here.' : 'Offline. Showing saved data.');
    } finally { setSyncing(false); }
  }), [lock, updateServer]);
  const { reload } = sync;
  const unlock = useCallback(async (cached?: DashboardCache) => {
    const { epoch } = session.current;
    await reload();
    if (epoch !== session.current.epoch) return;
    session.current = { epoch, unlocked: true };
    updateServer(cached ?? empty); setLoadError(''); setAuthStatus('unlocked'); void refresh();
  }, [reload, refresh, updateServer]);
  useEffect(() => {
    clearLegacyData();
    void getDashboardCache().then((cached) => { if (cached) return unlock(cached); setAuthStatus('locked'); }).catch(() => setAuthStatus('locked'));
  }, [unlock]);
  const transactions = useMemo(() => applyToTransactions(server.transactions, sync.queue), [server.transactions, sync.queue]);
  const recurring = useMemo(() => applyToBills(server.recurring, sync.queue), [server.recurring, sync.queue]);
  if (authStatus === 'booting') return <div className="loading-screen">Opening tracly…</div>;
  if (authStatus === 'locked') return <><LandingScreen initialError={loadError} onLogin={() => void unlock()} /><InstallPrompt /></>;
  return <><Dashboard transactions={transactions} recurring={recurring} loading={!server.cursor && !transactions.length && !loadError} syncing={syncing} syncError={loadError || sync.error} onQueueChange={async () => { await sync.reload(); void sync.flush(); }} onRefresh={() => { void sync.flush(true); void refresh(); }} onBillSaved={(rule) => saveBill(rule.id, rule)} pendingCount={sync.pending} failedCount={sync.failed} onUnauthorized={lock} onLock={() => { lock(); logout(); }} /><InstallPrompt /></>;
}

declare global { interface BeforeInstallPromptEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>; } }
