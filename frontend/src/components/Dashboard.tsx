import { useEffect, useMemo, useRef, useState } from 'react';
import type { RecurringTransaction, Transaction } from '../api/client';
import { CATEGORIES, type Category } from '../constants/categories';
import { CATEGORY_ICONS, CATEGORY_LABELS } from '../constants/categoryDisplay';
import { enqueue, localId, removeFromQueue, type Change } from '../db/offlineQueue';
import { useTheme } from '../hooks/useTheme';
import { dollars } from '../utils/format';
import { categoryGuesser, cleanName } from '../utils/names';
import { buildSpendingModel, indexSpending, isClearlyOff, type SpendingPeriod } from '../utils/spending';
import { Activity } from './Activity';
import { EditPayment } from './EditPayment';
import { Icon } from './Icon';
import { QuickAdd } from './QuickAdd';
import { ComingUp, RecurringPanel } from './RecurringPanel';
import { ReviewCard } from './ReviewCard';
import { Sheet } from './Sheet';
import { SpendingCard } from './SpendingCard';

const UNDO_MS = 7000;
type UndoNotice = { ids: string[]; message: string };
type Screen = 'home' | 'activity';
type OpenSheet = { name: 'add' } | { name: 'bills' } | { name: 'edit'; transaction: Transaction };
const currentScreen = (): Screen => window.location.hash === '#activity' ? 'activity' : 'home';

type Props = { transactions: Transaction[]; recurring: RecurringTransaction[]; loading: boolean; syncing: boolean; syncError: string; onQueueChange: () => Promise<void>; onRefresh: () => void; onBillSaved: (rule: RecurringTransaction) => void; pendingCount: number; failedCount: number; onUnauthorized: () => void; onLock: () => void };

export function Dashboard({ transactions, recurring, loading, syncing, syncError, onQueueChange, onRefresh, onBillSaved, pendingCount, failedCount, onUnauthorized, onLock }: Props) {
  const { theme, toggleTheme } = useTheme();
  const [screen, setScreen] = useState(currentScreen);
  const [sheet, setSheet] = useState<OpenSheet | null>(null);
  const [period, setPeriod] = useState<SpendingPeriod>('Month');
  const [category, setCategory] = useState<Category | undefined>();
  const [reviewCategory, setReviewCategory] = useState<Record<string, Category>>({});
  const [undoNotices, setUndoNotices] = useState<UndoNotice[]>([]);
  const [saveFailure, setSaveFailure] = useState<(() => void) | null>(null);
  const [online, setOnline] = useState(navigator.onLine);
  const [now, setNow] = useState(() => new Date());
  const timers = useRef(new Set<number>());
  useEffect(() => { const timer = window.setInterval(() => setNow(new Date()), 60_000); return () => window.clearInterval(timer); }, []);
  useEffect(() => () => { for (const timer of timers.current) window.clearTimeout(timer); }, []);
  useEffect(() => {
    const onScreen = () => { setScreen(currentScreen()); window.scrollTo(0, 0); };
    const onConnection = () => setOnline(navigator.onLine);
    window.addEventListener('hashchange', onScreen); window.addEventListener('online', onConnection); window.addEventListener('offline', onConnection);
    return () => { window.removeEventListener('hashchange', onScreen); window.removeEventListener('online', onConnection); window.removeEventListener('offline', onConnection); };
  }, []);

  const guess = useMemo(() => categoryGuesser(transactions), [transactions]);
  const shown = useMemo(() => transactions.map((transaction) => transaction.needsReview ? { ...transaction, category: reviewCategory[transaction.id] ?? guess(transaction) } : transaction), [transactions, reviewCategory, guess]);
  const spending = useMemo(() => indexSpending(shown), [shown]);
  const model = useMemo(() => buildSpendingModel(spending, now, period, category), [spending, now, period, category]);
  const categoryRows = useMemo(() => CATEGORIES.filter((item) => item !== 'INCOME').map((item) => ({ category: item, model: buildSpendingModel(spending, now, period, item) })).filter((item) => item.model.spent > 0).sort((a, b) => b.model.spent - a.model.spent), [spending, now, period]);
  const days = useMemo(() => { const month = buildSpendingModel(spending, now, 'Month', category); return month.days.filter(({ key }) => key <= month.today); }, [spending, now, category]);
  const reviewQueue = useMemo(() => shown.filter((item) => item.needsReview).sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)), [shown]);

  // Stored at once, so closing or locking the app loses nothing. It is sent shortly after Undo disappears.
  const change = async (changes: Change[], message: string) => {
    try {
      const ids = await enqueue(changes, UNDO_MS + 500);
      setSaveFailure(null);
      setUndoNotices((items) => [...items, { ids, message }]);
      const timer = window.setTimeout(() => { timers.current.delete(timer); setUndoNotices((items) => items.filter((item) => item.ids !== ids)); }, UNDO_MS);
      timers.current.add(timer);
      await onQueueChange();
    } catch { setSaveFailure(() => () => void change(changes, message)); }
  };
  const undo = async (notice: UndoNotice) => {
    setUndoNotices((items) => items.filter((item) => item !== notice));
    await removeFromQueue(notice.ids); await onQueueChange();
  };
  // A new payment gets its server ID while its sheet may be open.
  const currentId = ({ id }: Transaction) => shown.find((item) => item.id === id || (item.clientId && localId(item.clientId) === id))?.id ?? id;
  const deletePayment = (id: string) => void change([{ operation: 'delete', transactionId: id }], 'Payment deleted');
  const confirm = (items: Transaction[]) => void change(items.map(({ id, category: confirmed, note }) => ({ operation: 'update', transactionId: id, payload: { category: confirmed, note: cleanName(note), needsReview: false } })), items.length > 1 ? `${items.length} payments confirmed` : 'Payment confirmed');

  const waiting = pendingCount + failedCount, changes = waiting === 1 ? '1 change' : `${waiting} changes`;
  const problem = saveFailure ? { text: 'This device could not store the change.', retry: saveFailure }
    : !online ? { text: waiting ? `Offline. ${changes} will be sent later.` : 'Offline. Showing saved data.' }
    : failedCount ? { text: `${changes} could not be saved online.`, retry: onRefresh }
    : syncError ? { text: syncError, retry: onRefresh } : null;
  const toasts = <div className="undo-stack" role="status">{undoNotices.map((notice) => <div className="undo-toast" key={notice.ids[0]}><span>{notice.message}</span><button onClick={() => void undo(notice)}>Undo</button></div>)}</div>;
  const nav = (className: string) => <nav className={className} aria-label="Main">
    <a href="#home" aria-current={screen === 'home' ? 'page' : undefined}><Icon name="home" size={22} /><span>Home</span></a>
    <button className="add-button" aria-label="Add payment" onClick={() => setSheet({ name: 'add' })}><Icon name="plus" size={24} /></button>
    <a href="#activity" aria-current={screen === 'activity' ? 'page' : undefined}><Icon name="activity" size={22} /><span>Activity</span></a>
  </nav>;
  const tools = <><button className="icon-button" aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} onClick={toggleTheme}><Icon name={theme === 'dark' ? 'sun' : 'moon'} /></button><button className="icon-button" aria-label="Lock tracly" onClick={onLock}><Icon name="lock" /></button></>;
  const largest = categoryRows[0]?.model.spent ?? 1;

  return <div className="app-frame">
    <div className="rail">{nav('rail-nav')}{tools}</div>
    <div className="page">
      <header className="topbar"><span className="wordmark">tracly</span>{tools}</header>
      {problem && <div className="notice" role="alert"><Icon name="warning" size={18} /><span>{problem.text}</span>{problem.retry && <button className="text-button" onClick={problem.retry}>Try again</button>}</div>}
      <main>
        {loading ? <p className="empty centered" role="status">Loading your payments…</p>
          : screen === 'activity' ? <Activity transactions={shown} days={days} today={days[days.length - 1].key} category={category} onClearCategory={() => setCategory(undefined)} onEdit={(transaction) => setSheet({ name: 'edit', transaction })} onRefresh={onRefresh} refreshing={syncing} />
          : <div className={`home${reviewQueue.length ? ' has-review' : ''}`}>
            {transactions.length ? <SpendingCard model={model} period={period} onPeriod={setPeriod} category={category} onClearCategory={() => setCategory(undefined)} />
              : <section className="first-run"><h1>Am I okay this month?</h1><p>Add a payment and tracly starts to answer.</p><button className="pill-button" onClick={() => setSheet({ name: 'add' })}>Add payment</button></section>}
            {reviewQueue.length > 0 && <ReviewCard queue={reviewQueue} onCategory={(id, item) => setReviewCategory((items) => ({ ...items, [id]: item }))} onConfirm={confirm} onDelete={deletePayment} />}
            {categoryRows.length > 0 && <section className="card categories" aria-labelledby="categories-title"><div className="card-heading"><h2 id="categories-title">Where it goes</h2></div><div className="category-list">{categoryRows.map(({ category: item, model: itemModel }) => <button key={item} className="row category-row" aria-pressed={category === item} onClick={() => { setCategory(category === item ? undefined : item); window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }}><span className="row-icon"><Icon name={CATEGORY_ICONS[item]} size={18} /></span><span className="row-copy"><strong>{CATEGORY_LABELS[item]}</strong><span className="category-bar"><span style={{ width: `${Math.max(2, itemModel.spent / largest * 100)}%` }} /></span></span><span className="row-amount">{dollars(itemModel.spent)}{isClearlyOff(itemModel) && <small className={`tone-${itemModel.status}`}>{dollars(itemModel.difference)} {itemModel.status}</small>}</span></button>)}</div></section>}
            <ComingUp rules={recurring} onOpen={() => setSheet({ name: 'bills' })} />
          </div>}
      </main>
    </div>
    {nav('bottom-nav')}
    {sheet?.name !== 'bills' && toasts}
    {sheet?.name === 'add' && <Sheet title="Add payment" onClose={() => setSheet(null)}><QuickAdd transactions={transactions} onAdded={() => { setSheet(null); void onQueueChange(); }} /></Sheet>}
    {sheet?.name === 'bills' && <Sheet title="Bills" onClose={() => setSheet(null)} outside={toasts}><RecurringPanel rules={recurring} onSaved={onBillSaved} onChange={change} onUnauthorized={onUnauthorized} /></Sheet>}
    {sheet?.name === 'edit' && <Sheet title="Edit payment" onClose={() => setSheet(null)}><EditPayment transaction={sheet.transaction} onSave={(payload) => { void change([{ operation: 'update', transactionId: currentId(sheet.transaction), payload }], 'Payment updated'); setSheet(null); }} onDelete={() => { deletePayment(currentId(sheet.transaction)); setSheet(null); }} /></Sheet>}
  </div>;
}
