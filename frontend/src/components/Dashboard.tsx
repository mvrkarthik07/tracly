import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { ApiError, type Transaction } from '../api/client';
import { enqueueDeleteTransaction, enqueueUpdateTransaction } from '../db/offlineQueue';
import type { RecurringTransaction } from '../api/client';
import { CATEGORIES, type Category } from '../constants/categories';
import { useTheme } from '../hooks/useTheme';
import { buildSpendingModel, dailyBarHeights, type SpendingPeriod } from '../utils/spending';
import { Icon, type IconName } from './Icon';
import { QuickAdd } from './QuickAdd';
import { RecurringPanel } from './RecurringPanel';
import { SpendChart } from './SpendChart';

const CATEGORY_LABELS: Record<Category, string> = { FOOD: 'Food & drink', TRANSPORT: 'Transport', BILLS: 'Bills', SHOPPING: 'Shopping', ENTERTAINMENT: 'Entertainment', HEALTH: 'Health', INCOME: 'Income', OTHER: 'Other' };
const CATEGORY_ICONS: Record<Category, IconName> = { FOOD: 'food', TRANSPORT: 'transport', BILLS: 'bills', SHOPPING: 'shopping', ENTERTAINMENT: 'entertainment', HEALTH: 'health', INCOME: 'income', OTHER: 'other' };
const money = (value: number) => `$${Math.abs(value).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
const formatDate = (value: string) => new Intl.DateTimeFormat('en', { timeZone: 'Asia/Singapore', month: 'short', day: 'numeric' }).format(new Date(value));
const singaporeKey = (value: string | Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Singapore', year: 'numeric', month: '2-digit', day: '2-digit' }).format(typeof value === 'string' ? new Date(value) : value);
const cleanName = (note: string | null) => (note ?? '').replace(/^possible duplicate:\s*/i, '').trim();
const nameKey = (transaction: Transaction) => cleanName(transaction.note).toLocaleLowerCase();
type UndoNotice = { id: string; message: string };
type UndoSchedule = (message: string, undo: () => void, commit: () => Promise<void>, failureMessage: string) => void;
const saveConfirmedName = (transaction: Transaction, category: Category, setCategories: Dispatch<SetStateAction<Record<string, Category>>>) => {
  const key = nameKey(transaction); if (!key) return;
  setCategories((items) => { const next = { ...items, [key]: category }; localStorage.setItem('tracly-review-categories', JSON.stringify(next)); return next; });
};

type Props = { transactions: Transaction[]; recurring: RecurringTransaction[]; syncing: boolean; syncError: string; onAdd: (transaction: Transaction) => void; onQueued: () => void; onRefresh: () => void; onRecurringChange: (rules: RecurringTransaction[]) => void; pendingCount: number; failedCount: number; onLogout: () => void };

export function Dashboard({ transactions, recurring, syncing, syncError, onAdd, onQueued, onRefresh, onRecurringChange, pendingCount, failedCount, onLogout }: Props) {
  const { theme, toggleTheme } = useTheme();
  const [period, setPeriod] = useState<SpendingPeriod>('Month');
  const [category, setCategory] = useState<Category | undefined>();
  const [inspectedDay, setInspectedDay] = useState<string | null>(null);
  const [filterDay, setFilterDay] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [search, setSearch] = useState('');
  const [reviewCategory, setReviewCategory] = useState<Record<string, Category>>({});
  const [reviewPickerOpen, setReviewPickerOpen] = useState<string | null>(null);
  const [categoryByName, setCategoryByName] = useState<Record<string, Category>>(() => { try { return JSON.parse(localStorage.getItem('tracly-review-categories') ?? '{}') as Record<string, Category>; } catch { return {}; } });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Partial<Transaction>>({});
  const [editError, setEditError] = useState('');
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [optimisticUpdates, setOptimisticUpdates] = useState<Record<string, Transaction>>({});
  const [optimisticDeletes, setOptimisticDeletes] = useState<Set<string>>(new Set());
  const [undoNotices, setUndoNotices] = useState<UndoNotice[]>([]);
  const [saveFailure, setSaveFailure] = useState<{ message: string; retry: () => Promise<void> } | null>(null);
  const timers = useRef(new Map<string, number>());
  const undoCallbacks = useRef(new Map<string, () => void>());
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const timer = window.setInterval(() => setNow(new Date()), 60_000); return () => window.clearInterval(timer); }, []);
  useEffect(() => () => { for (const timer of timers.current.values()) window.clearTimeout(timer); }, []);
  useEffect(() => {
    if (!showAdd) return;
    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setShowAdd(false); };
    document.body.style.overflow = 'hidden'; window.addEventListener('keydown', closeOnEscape);
    return () => { document.body.style.overflow = previousOverflow; window.removeEventListener('keydown', closeOnEscape); };
  }, [showAdd]);
  const displayTransactions = useMemo(() => transactions.filter((transaction) => !optimisticDeletes.has(transaction.id)).map((transaction) => optimisticUpdates[transaction.id] ?? transaction), [optimisticDeletes, optimisticUpdates, transactions]);
  useEffect(() => {
    setOptimisticUpdates((updates) => Object.fromEntries(Object.entries(updates).filter(([id, update]) => {
      const current = transactions.find((transaction) => transaction.id === id);
      return !current || current.amount !== update.amount || current.category !== update.category || current.note !== update.note || current.type !== update.type || current.needsReview !== update.needsReview;
    })));
    setOptimisticDeletes((deleted) => new Set([...deleted].filter((id) => transactions.some((transaction) => transaction.id === id))));
  }, [transactions]);
  const effectiveTransactions = useMemo(() => displayTransactions.map((transaction) => transaction.needsReview ? { ...transaction, category: reviewCategory[transaction.id] ?? categoryByName[nameKey(transaction)] ?? transaction.category } : transaction), [displayTransactions, reviewCategory, categoryByName]);
  const model = useMemo(() => buildSpendingModel(effectiveTransactions, now, period, category), [effectiveTransactions, now, period, category]);
  const allModel = useMemo(() => buildSpendingModel(effectiveTransactions, now, period), [effectiveTransactions, now, period]);
  const activeKey = inspectedDay ?? filterDay ?? model.today;
  const activeIndex = model.days.findIndex((day) => day.key === activeKey);
  const todayIndex = model.days.findIndex((day) => day.key === model.today);
  const activeDay = model.days[activeIndex] ?? model.days[todayIndex];
  const amountHeadline = activeIndex > todayIndex ? model.projected[activeIndex] : activeDay?.running ?? model.spent;
  const scheduleUndo: UndoSchedule = (message, undo, commit, failureMessage) => {
    const id = crypto.randomUUID();
    undoCallbacks.current.set(id, undo);
    setUndoNotices((items) => [...items, { id, message }]);
    const timer = window.setTimeout(() => {
      timers.current.delete(id); undoCallbacks.current.delete(id);
      setUndoNotices((items) => items.filter((item) => item.id !== id));
      const attempt = async () => {
        try { await commit(); setSaveFailure(null); }
        catch (error) {
          if (error instanceof ApiError && error.status === 401) { onLogout(); return; }
          const detail = error instanceof Error ? error.message : 'Unknown error';
          setSaveFailure({ message: `${failureMessage}: ${detail}`, retry: attempt });
        }
      };
      void attempt();
    }, 7000);
    timers.current.set(id, timer);
  };
  const undo = (id: string) => {
    const timer = timers.current.get(id); if (timer) window.clearTimeout(timer);
    timers.current.delete(id); const callback = undoCallbacks.current.get(id); undoCallbacks.current.delete(id);
    setUndoNotices((items) => items.filter((item) => item.id !== id)); callback?.();
  };
  const categoryRows = useMemo(() => CATEGORIES.filter((item) => item !== 'INCOME').map((item) => {
    const value = buildSpendingModel(effectiveTransactions, now, period, item);
    const amount = value.spent;
    return { category: item, amount, status: value.status, difference: value.difference, historyCount: value.historyCount };
  }).filter((item) => item.amount > 0 || item.historyCount > 0).sort((a, b) => b.amount - a.amount), [effectiveTransactions, now, period]);
  const categoryMax = Math.max(1, ...categoryRows.map((item) => item.amount));
  const visibleTransactions = effectiveTransactions.filter((item) => !item.needsReview && (!category || item.category === category) && (!filterDay || singaporeKey(item.occurredAt) === filterDay) && (!search.trim() || `${cleanName(item.note)} ${CATEGORY_LABELS[item.category as Category] ?? item.category}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()))).sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  const reviewQueue = effectiveTransactions.filter((item) => item.needsReview).sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  const activityGroups = useMemo(() => {
    const groups = new Map<string, Transaction[]>();
    for (const transaction of visibleTransactions) { const key = singaporeKey(transaction.occurredAt); groups.set(key, [...(groups.get(key) ?? []), transaction]); }
    const todayKey = singaporeKey(now), yesterdayDate = new Date(`${todayKey}T00:00:00Z`); yesterdayDate.setUTCDate(yesterdayDate.getUTCDate() - 1); const yesterdayKey = yesterdayDate.toISOString().slice(0, 10);
    return [...groups].map(([key, items]) => ({ key, label: key === todayKey ? 'Today' : key === yesterdayKey ? 'Yesterday' : new Intl.DateTimeFormat('en', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' }).format(new Date(`${key}T12:00:00Z`)), items }));
  }, [visibleTransactions, now]);
  const visibleDays = model.days.filter((day) => day.key <= model.today);
  const heights = dailyBarHeights(visibleDays.map((day) => day.amount));
  const isOnline = navigator.onLine;
  const goTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const saveEdit = async () => {
    if (!editingId) return;
    const amount = Number(draft.amount), current = effectiveTransactions.find((item) => item.id === editingId);
    if (!Number.isFinite(amount) || amount <= 0 || !current) { setEditError('Enter an amount greater than zero.'); return; }
    const payload = { amount, type: draft.type ?? current.type, category: draft.category ?? current.category, note: draft.note ?? '', needsReview: false };
    const id = editingId, previous = optimisticUpdates[id];
    setOptimisticUpdates((items) => ({ ...items, [id]: { ...current, ...payload, amount: amount.toFixed(2), note: payload.note || null, updatedAt: new Date().toISOString() } }));
    setEditingId(null); setEditError('');
    scheduleUndo('Payment updated', () => setOptimisticUpdates((items) => { const next = { ...items }; if (previous) next[id] = previous; else delete next[id]; return next; }), async () => {
      await enqueueUpdateTransaction(id, payload);
      if (current.needsReview) saveConfirmedName({ ...current, note: payload.note || null }, payload.category as Category, setCategoryByName);
      onQueued();
    }, 'Could not save payment');
  };
  const deleteTransaction = async (id: string) => {
    setOptimisticDeletes((items) => new Set(items).add(id));
    scheduleUndo('Payment deleted', () => setOptimisticDeletes((items) => { const next = new Set(items); next.delete(id); return next; }), async () => { await enqueueDeleteTransaction(id); onQueued(); }, 'Could not delete payment');
  };
  const confirmReview = async (transaction: Transaction) => {
    const guessed = reviewCategory[transaction.id] ?? categoryByName[nameKey(transaction)] ?? transaction.category;
    const previous = optimisticUpdates[transaction.id];
    setOptimisticUpdates((items) => ({ ...items, [transaction.id]: { ...transaction, category: guessed, needsReview: false } }));
    scheduleUndo('Payment confirmed', () => setOptimisticUpdates((items) => { const next = { ...items }; if (previous) next[transaction.id] = previous; else delete next[transaction.id]; return next; }), async () => {
      await enqueueUpdateTransaction(transaction.id, { category: guessed, needsReview: false });
      saveConfirmedName(transaction, guessed, setCategoryByName); onQueued();
    }, 'Could not confirm payment');
  };
  const confirmAll = () => {
    const confirmed = reviewQueue.map((transaction) => ({ transaction, category: reviewCategory[transaction.id] ?? categoryByName[nameKey(transaction)] ?? transaction.category }));
    const previous = Object.fromEntries(confirmed.map(({ transaction }) => [transaction.id, optimisticUpdates[transaction.id]]));
    setOptimisticUpdates((items) => ({ ...items, ...Object.fromEntries(confirmed.map(({ transaction, category: itemCategory }) => [transaction.id, { ...transaction, category: itemCategory, needsReview: false }])) }));
    scheduleUndo('All payments confirmed', () => setOptimisticUpdates((items) => { const next = { ...items }; confirmed.forEach(({ transaction }) => { const old = previous[transaction.id]; if (old) next[transaction.id] = old; else delete next[transaction.id]; }); return next; }), async () => {
      await Promise.all(confirmed.map(({ transaction, category: itemCategory }) => enqueueUpdateTransaction(transaction.id, { category: itemCategory, needsReview: false })));
      setCategoryByName((items) => { const next = { ...items }; confirmed.forEach(({ transaction, category: itemCategory }) => { if (nameKey(transaction)) next[nameKey(transaction)] = itemCategory; }); localStorage.setItem('tracly-review-categories', JSON.stringify(next)); return next; });
      onQueued();
    }, 'Could not confirm all payments');
  };
  const periodAmount = model.status === 'usual' ? 'Within usual' : `${money(model.difference)} ${model.status} usual`;
  return <div className="app-frame">
    <aside className="desktop-rail" aria-label="Main navigation"><div className="rail-brand">t</div><button aria-label="Home" onClick={() => goTo('home')}><Icon name="home" /></button><button aria-label="Activity" onClick={() => goTo('activity')}><Icon name="activity" /></button><button aria-label="Bills" onClick={() => goTo('bills')}><Icon name="bills" /></button><span className="rail-spacer" /><button aria-label="Lock Tracly" onClick={onLogout}><Icon name="lock" /></button></aside>
    <main className="dashboard-shell" id="home">
      <header className="topbar"><a className="wordmark" href="#home">tracly</a><div className="top-actions"><span className={`sync-state${syncing ? ' is-syncing' : ''}`}><span className="sync-dot" />{syncing ? 'Syncing' : isOnline ? 'Up to date' : 'Offline'}</span><button className="pill-button top-add" onClick={() => setShowAdd(true)}><Icon name="plus" size={17} />Add payment</button><button className="icon-button theme-button" aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} onClick={toggleTheme}><Icon name={theme === 'dark' ? 'sun' : 'moon'} /></button><button className="icon-button lock-button" aria-label="Lock Tracly" onClick={onLogout}><Icon name="lock" /></button></div></header>
      <div className="content-area">
        {saveFailure && <div className="sync-notice save-failure" role="alert"><span>{saveFailure.message}</span><button onClick={() => void saveFailure.retry()}>Try again</button></div>}
        {(syncError || pendingCount > 0 || failedCount > 0) && <div className="sync-notice" role="status"><span>{syncError || (failedCount ? `${failedCount} changes need another try.` : `${pendingCount} changes waiting to sync.`)}</span><button onClick={onRefresh}>Try again</button></div>}
        {displayTransactions.length === 0 ? <div className="first-run card"><p>A clearer picture starts with one payment.</p><button className="pill-button" onClick={() => setShowAdd(true)}><Icon name="plus" size={18} />Add payment</button>{recurring.length > 0 && <section className="bills-card card" id="bills"><RecurringPanel rules={recurring} onChange={onRecurringChange} scheduleUndo={scheduleUndo} onUnauthorized={onLogout} /></section>}</div> : <div className="dashboard-grid">
          <section className="main-column">
            <section className="spending-card card" aria-label="Spending summary">
              <div className="spending-heading"><div><p className="quiet-label">Spent this {period.toLowerCase()}</p><h1 className="spend-total">${amountHeadline.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</h1><div className={`pace-pill pace-${model.status}`}><Icon name={model.status === 'over' ? 'arrow-up' : 'arrow-down'} size={16} />{periodAmount}</div><p className="forecast-text">Heading for <strong>${model.forecast.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}</strong></p></div><div className="period-switch" role="tablist" aria-label="Spending period">{(['Week', 'Month', 'Quarter', 'Year'] as SpendingPeriod[]).map((item) => <button role="tab" aria-selected={period === item} className={period === item ? 'selected' : ''} key={item} onClick={() => { setPeriod(item); setInspectedDay(null); setFilterDay(null); }}>{item}</button>)}</div></div>
              {category && <button className="filter-chip" aria-label={`Clear ${CATEGORY_LABELS[category]} filter`} onClick={() => setCategory(undefined)}><span>{CATEGORY_LABELS[category]}</span><Icon name="close" size={16} /></button>}
              {filterDay && <button className="filter-chip" aria-label="Clear selected day" onClick={() => { setFilterDay(null); setInspectedDay(null); }}><span>{formatDate(`${filterDay}T12:00:00Z`)}</span><Icon name="close" size={16} /></button>}
              <SpendChart model={model} period={period} category={category} inspectedDay={inspectedDay ?? filterDay} onInspect={setInspectedDay} />
            </section>
            <section className="daily-card card" aria-label="Daily spending"><div className="panel-title-row"><div><p className="quiet-label">Daily spending</p><h2>Each day, at a glance</h2></div><span className="quiet-total">{(inspectedDay ?? filterDay) && (inspectedDay ?? filterDay)! <= model.today ? `$${(activeDay?.amount ?? 0).toFixed(2)}` : `${visibleDays.length} days`}</span></div><div className="daily-bars">{visibleDays.map((day, index) => { const date = Number(day.key.slice(-2)); const showLabel = period === 'Week' || (period === 'Month' && (date === 1 || date % 5 === 0 || day.key === model.today)) || (period === 'Quarter' && (date === 1 || date % 14 === 0 || day.key === model.today)) || (period === 'Year' && (date === 1 || day.key === model.today)); return <button key={day.key} className={`day-bar-button${day.key === model.today ? ' is-today' : ''}${day.key === activeKey ? ' is-selected' : ''}`} aria-label={`${formatDate(`${day.key}T12:00:00Z`)} spent $${day.amount.toFixed(2)}`} onClick={() => { setFilterDay(day.key); setInspectedDay(day.key); }}><span className="day-bar-value" aria-hidden="true" /><span className="day-bar-track"><span className={`day-bar${day.key === model.today ? ' today' : ''}`} style={{ height: `${heights[index]?.height ?? 2}%` }} /></span><span className="day-bar-label">{showLabel ? new Intl.DateTimeFormat('en', { timeZone: 'UTC', weekday: period === 'Week' ? 'short' : undefined, day: period === 'Week' ? undefined : 'numeric' }).format(new Date(`${day.key}T12:00:00Z`)) : ''}</span></button>; })}</div></section>
          </section>
          <aside className="side-column">
            <section className="categories-card card" id="categories"><div className="panel-title-row"><div><p className="quiet-label">Spending breakdown</p><h2>Where it goes</h2></div><span className="quiet-total">${allModel.spent.toLocaleString('en-US', { maximumFractionDigits: 0 })}</span></div><div className="category-list">{categoryRows.length ? categoryRows.map((item) => <button key={item.category} className={`category-row${category === item.category ? ' active' : ''}`} aria-pressed={category === item.category} onClick={() => { setCategory(category === item.category ? undefined : item.category); setInspectedDay(null); }}><span className="category-icon"><Icon name={CATEGORY_ICONS[item.category]} size={18} /></span><span className="category-info"><span className="category-name">{CATEGORY_LABELS[item.category]}</span><span className="category-bar"><span style={{ width: `${Math.max(4, item.amount / categoryMax * 100)}%` }} /></span></span><span className="category-amount">${item.amount.toLocaleString('en-US', { maximumFractionDigits: 0 })}{item.status !== 'usual' && <small className={`category-delta ${item.status}`}>{item.status === 'over' ? 'Over usual' : 'Under usual'}</small>}</span></button>) : <p className="empty-copy">Your categories will show up here as you spend.</p>}</div></section>
            <section className="activity-card card" id="activity"><div className="panel-title-row"><div><p className="quiet-label">Your transactions</p><h2>Activity</h2></div><button className="icon-button refresh-button" aria-label="Refresh activity" onClick={onRefresh}><Icon name="activity" size={18} /></button></div><label className="activity-search"><Icon name="activity" size={18} /><input aria-label="Search payments by name" placeholder="Search by name" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
              {reviewQueue.length > 0 && (() => { const transaction = reviewQueue[0]; const guessed = reviewCategory[transaction.id] ?? categoryByName[nameKey(transaction)] ?? transaction.category; return <section className="review-panel" aria-label="Payment to check"><div className="review-head"><div><p className="quiet-label">Payments to check</p><h3>{cleanName(transaction.note) || 'Imported payment'}</h3></div><span className="review-count">{reviewQueue.length} unchecked</span></div><div className="review-detail"><strong>{transaction.type === 'INCOME' ? '+' : '−'}${Number(transaction.amount).toFixed(2)}</strong><button className="review-guess" aria-expanded={reviewPickerOpen === transaction.id} onClick={() => setReviewPickerOpen(reviewPickerOpen === transaction.id ? null : transaction.id)}><Icon name={CATEGORY_ICONS[guessed]} size={17} />{CATEGORY_LABELS[guessed]}<Icon name="chevron" size={16} /></button></div>{reviewPickerOpen === transaction.id && <div className="review-category-picker" aria-label="Choose category">{CATEGORIES.map((item) => <button key={item} className={item === guessed ? 'selected' : ''} onClick={() => { setReviewCategory((items) => ({ ...items, [transaction.id]: item })); setReviewPickerOpen(null); }}><Icon name={CATEGORY_ICONS[item]} size={17} />{CATEGORY_LABELS[item]}</button>)}</div>}<div className="review-actions"><button className="pill-button" onClick={() => confirmReview(transaction)}>Confirm</button>{reviewQueue.length > 1 && <button className="pill-button secondary" onClick={confirmAll}>Confirm all</button>}</div></section>; })()}
              {activityGroups.length ? <div className="activity-groups">{activityGroups.map((group) => <section className="activity-day" key={group.key}><h3>{group.label}</h3><div className="transaction-list">{group.items.map((transaction) => editingId === transaction.id ? <div className="edit-transaction" key={transaction.id}><select aria-label="Transaction category" value={draft.category ?? transaction.category} onChange={(event) => setDraft({ ...draft, category: event.target.value as Category })}>{CATEGORIES.map((item) => <option key={item} value={item}>{CATEGORY_LABELS[item]}</option>)}</select><input aria-label="Transaction amount" type="number" min="0.01" step="0.01" value={draft.amount ?? ''} onChange={(event) => setDraft({ ...draft, amount: event.target.value })} /><input aria-label="Transaction name" value={draft.note ?? ''} onChange={(event) => setDraft({ ...draft, note: event.target.value })} /><div className="edit-actions"><button className="pill-button" onClick={() => void saveEdit()}>Save</button><button className="pill-button secondary" onClick={() => setEditingId(null)}>Cancel</button></div>{editError && <small className="form-error">{editError}</small>}</div> : <TransactionRow key={transaction.id} transaction={transaction} label={CATEGORY_LABELS[transaction.category as Category] ?? transaction.category} onEdit={() => { setEditingId(transaction.id); setDraft(transaction); }} onDelete={() => void deleteTransaction(transaction.id)} error={rowErrors[transaction.id]} />)}</div></section>)}</div> : <p className="empty-copy">No payments match that search.</p>}</section>
            <section className="bills-card card" id="bills"><RecurringPanel rules={recurring} onChange={onRecurringChange} scheduleUndo={scheduleUndo} onUnauthorized={onLogout} /></section>
          </aside>
        </div>}
      </div>
      <nav className="mobile-nav" aria-label="Main navigation"><button onClick={() => goTo('home')}><Icon name="home" size={21} /><span>Home</span></button><button onClick={() => goTo('activity')}><Icon name="activity" size={21} /><span>Activity</span></button><button className="mobile-add" aria-label="Add transaction" onClick={() => setShowAdd(true)}><Icon name="plus" size={24} /></button><button onClick={() => goTo('bills')}><Icon name="bills" size={21} /><span>Bills</span></button></nav>
      {showAdd && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowAdd(false); }}><section className="add-modal card" role="dialog" aria-modal="true" aria-labelledby="add-title"><div className="modal-heading"><h2 id="add-title">Add a transaction</h2><button className="icon-button" aria-label="Close" onClick={() => setShowAdd(false)}><Icon name="close" /></button></div><QuickAdd transactions={transactions} onOptimistic={(transaction) => { onAdd(transaction); setShowAdd(false); }} onQueued={onQueued} /></section></div>}
      <div className="undo-stack" aria-live="polite">{undoNotices.map((notice) => <div className="undo-toast" key={notice.id}><span>{notice.message}</span><button onClick={() => undo(notice.id)}>Undo</button></div>)}</div>
    </main>
  </div>;
}

function TransactionRow({ transaction, label, onEdit, onDelete, onConfirm, error }: { transaction: Transaction; label: string; onEdit: () => void; onDelete: () => void; onConfirm?: () => void; error?: string }) {
  return <div className="transaction-row"><button className="transaction-main" aria-label={`Edit ${label} payment`} onClick={onEdit}><span className="transaction-category-icon"><Icon name={CATEGORY_ICONS[transaction.category as Category] ?? 'other'} size={18} /></span><span className="transaction-copy"><strong>{label}</strong><small>{transaction.note || formatDate(transaction.occurredAt)}{transaction.needsReview && <span className="review-tag">Review</span>}</small></span><span className={`transaction-amount${transaction.type === 'INCOME' ? ' income' : ''}`}>{transaction.type === 'INCOME' ? '+' : '−'}${Number(transaction.amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span></button>{onConfirm && <button className="pill-button confirm-button" onClick={onConfirm}>Confirm</button>}<button className="icon-button row-delete" aria-label="Delete transaction" onClick={onDelete}><Icon name="delete" size={17} /></button>{error && <small className="form-error transaction-error">{error}</small>}</div>;
}
