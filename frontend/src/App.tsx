import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, getRecurring, getTransactions, getWeeklyReports, logout, type RecurringTransaction, type Transaction, type WeeklyReport } from './api/client';
import { Dashboard } from './components/Dashboard';
import { LandingScreen } from './components/LandingScreen';
import { useSync } from './hooks/useSync';
import { clearDashboardCache, clearFinanceApiCache, getDashboardCache, setDashboardCache } from './db/dashboardCache';
import { aggregateTransactions, singaporePeriodStart } from './utils/summary';

function InstallPrompt() {
  const [prompt, setPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  useEffect(() => { const onPrompt = (event: Event) => { event.preventDefault(); setPrompt(event as BeforeInstallPromptEvent); }; window.addEventListener('beforeinstallprompt', onPrompt); return () => window.removeEventListener('beforeinstallprompt', onPrompt); }, []);
  if (!prompt) return null;
  return <div className="install-prompt"><span>Keep tracly close.</span><button onClick={() => { void prompt.prompt(); setPrompt(null); }}>Install app</button><button className="dismiss" onClick={() => setPrompt(null)}>×</button></div>;
}

export default function App() {
  const [authStatus, setAuthStatus] = useState<'booting' | 'locked' | 'unlocked'>('booting');
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [reports, setReports] = useState<WeeklyReport[]>([]);
  const [recurring, setRecurring] = useState<RecurringTransaction[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const requestEpoch = useRef(0);
  const replaceSynced = useCallback((clientId: string, transaction: Transaction) => setTransactions((items) => items.map((item) => item.clientId === clientId || item.id === clientId ? transaction : item)), []);
  const lock = useCallback(async () => { requestEpoch.current++; setAuthStatus('locked'); setTransactions([]); setReports([]); setRecurring([]); await Promise.all([clearDashboardCache(), clearFinanceApiCache()]); }, []);
  const sync = useSync(replaceSynced, authStatus === 'unlocked', () => { void lock(); });
  const refreshDashboard = useCallback(async () => {
    const epoch = requestEpoch.current;
    setSyncing(true);
    try {
      const [nextTransactions, nextReports, nextRecurring] = await Promise.all([getTransactions(), getWeeklyReports(8), getRecurring()]);
      if (epoch !== requestEpoch.current) return;
      setTransactions(nextTransactions); setReports(nextReports); setRecurring(nextRecurring);
      await setDashboardCache({ transactions: nextTransactions, reports: nextReports, recurring: nextRecurring }); setLoadError('');
    } catch (error) {
      if (epoch !== requestEpoch.current) return;
      if (error instanceof ApiError && error.status === 401) await lock();
      else setLoadError(navigator.onLine ? 'Could not sync. Your saved data is still available; try again.' : 'Offline. Showing saved data.');
    } finally { setSyncing(false); }
  }, [lock]);
  useEffect(() => {
    let active = true;
    void getDashboardCache().then((cached) => {
      if (!active) return;
      if (!cached) { setAuthStatus('locked'); return; }
      setTransactions(cached.transactions); setReports(cached.reports); setRecurring(cached.recurring);
      setAuthStatus('unlocked'); void refreshDashboard();
    }).catch(() => { if (active) setAuthStatus('locked'); });
    return () => { active = false; };
  }, [refreshDashboard]);
  useEffect(() => { if (authStatus === 'unlocked') void setDashboardCache({ transactions, reports, recurring }); }, [authStatus, transactions, reports, recurring]);
  const handleAuthenticated = useCallback(async () => {
    const cached = await getDashboardCache();
    if (cached) { setTransactions(cached.transactions); setReports(cached.reports); setRecurring(cached.recurring); }
    setLoadError(''); setAuthStatus('unlocked'); void refreshDashboard();
  }, [refreshDashboard]);
  const addOptimistic = (transaction: Transaction) => setTransactions((items) => [transaction, ...items]);
  const handleLogout = async () => { await logout().catch(() => undefined); await lock(); };
  const now = new Date();
  const summaries = useMemo(() => ({ week: aggregateTransactions(transactions, singaporePeriodStart(now, 'week'), now), month: aggregateTransactions(transactions, singaporePeriodStart(now, 'month'), now) }), [transactions]);
  if (authStatus === 'booting') return <div className="loading-screen">Opening tracly…</div>;
  if (authStatus === 'locked') return <><LandingScreen initialError={loadError} onLogin={() => void handleAuthenticated()} /><InstallPrompt /></>;
  return <><Dashboard transactions={transactions} recurring={recurring} reports={reports} summary={summaries.month} weekSummary={summaries.week} report={reports[0] ?? null} syncing={syncing} syncError={loadError} onAdd={addOptimistic} onQueued={() => void sync.flush()} onRefresh={() => void refreshDashboard()} onRecurringChange={setRecurring} pendingCount={sync.pendingCount} failedCount={sync.failedCount} onLogout={() => void handleLogout()} /><InstallPrompt /></>;
}

declare global { interface BeforeInstallPromptEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>; } }
