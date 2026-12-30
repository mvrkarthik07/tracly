import { FormEvent, useState } from 'react';
import { ApiError, createRecurring, deleteRecurring, updateRecurring, type NewRecurringTransaction, type RecurringTransaction, type TxType } from '../api/client';
import { CATEGORIES, type Category } from '../constants/categories';
import { CategoryChips } from './CategoryChips';
import { Icon, type IconName } from './Icon';

type FormState = { amount: string; type: TxType; category: Category; note: string; dayOfMonth: string; startDate: string; endDate: string };
const today = () => new Date().toISOString().slice(0, 10);
const emptyForm = (): FormState => ({ amount: '', type: 'EXPENSE', category: 'OTHER', note: '', dayOfMonth: '1', startDate: today(), endDate: '' });
const toForm = (rule: RecurringTransaction): FormState => ({ amount: rule.amount, type: rule.type, category: rule.category, note: rule.note ?? '', dayOfMonth: String(rule.dayOfMonth), startDate: rule.startDate.slice(0, 10), endDate: rule.endDate?.slice(0, 10) ?? '' });
const categoryIcon: Record<Category, IconName> = { FOOD: 'food', TRANSPORT: 'transport', BILLS: 'bills', SHOPPING: 'shopping', ENTERTAINMENT: 'entertainment', HEALTH: 'health', INCOME: 'income', OTHER: 'other' };
const categoryLabel: Record<Category, string> = { FOOD: 'Food & drink', TRANSPORT: 'Transport', BILLS: 'Bills', SHOPPING: 'Shopping', ENTERTAINMENT: 'Entertainment', HEALTH: 'Health', INCOME: 'Income', OTHER: 'Other' };

const dayKey = (date: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Singapore', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
const nextCharge = (rule: RecurringTransaction) => {
  const todayKey = dayKey(new Date()), [year, month] = todayKey.split('-').map(Number);
  const dateInMonth = (y: number, m: number) => { const date = new Date(Date.UTC(y, m - 1, 1)); date.setUTCMonth(date.getUTCMonth() + 1, 0); return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(Math.min(rule.dayOfMonth, date.getUTCDate())).padStart(2, '0')}`; };
  let key = dateInMonth(year, month);
  if (key <= todayKey) { const nextMonth = new Date(Date.UTC(year, month, 1)); key = dateInMonth(nextMonth.getUTCFullYear(), nextMonth.getUTCMonth() + 1); }
  if (dayKey(new Date(rule.startDate)) > key || (rule.endDate && dayKey(new Date(rule.endDate)) < key)) return null;
  const diff = Math.round((new Date(`${key}T00:00:00Z`).getTime() - new Date(`${todayKey}T00:00:00Z`).getTime()) / 86400000);
  return { key, label: diff === 1 ? 'Tomorrow' : `In ${diff} days` };
};

type Props = { rules: RecurringTransaction[]; onChange: (rules: RecurringTransaction[]) => void; scheduleUndo: (message: string, undo: () => void, commit: () => Promise<void>, failureMessage: string) => void; onUnauthorized: () => void };
export function RecurringPanel({ rules, onChange, scheduleUndo, onUnauthorized }: Props) {
  const [form, setForm] = useState<FormState | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState<(() => Promise<void>) | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const amount = Number(form?.amount);
    const dayOfMonth = Number(form?.dayOfMonth);
    if (!form || !Number.isFinite(amount) || amount <= 0 || !Number.isInteger(dayOfMonth) || dayOfMonth < 1 || dayOfMonth > 31 || !form.startDate) { setError('Enter a valid amount, start date, and day from 1 to 31.'); return; }
    const payload: NewRecurringTransaction = { amount, type: form.type, category: form.category, note: form.note.trim() || undefined, dayOfMonth, startDate: form.startDate, endDate: form.endDate || null };
    try {
      if (editingId) {
        const rule = rules.find((item) => item.id === editingId); if (!rule) return;
        const optimistic = { ...rule, ...payload, amount: amount.toFixed(2), updatedAt: new Date().toISOString() };
        onChange(rules.map((item) => item.id === editingId ? optimistic : item)); setForm(null); setEditingId(null); setError('');
        scheduleUndo('Bill updated', () => onChange(rules), async () => { const saved = await updateRecurring(editingId, payload); onChange(rules.map((item) => item.id === editingId ? saved : item)); }, 'Could not save bill');
        return;
      }
      const saved = await createRecurring(payload);
      onChange(editingId ? rules.map((rule) => rule.id === editingId ? saved : rule) : [...rules, saved].sort((left, right) => left.dayOfMonth - right.dayOfMonth));
      setForm(null); setEditingId(null); setError('');
    } catch (caught) { if (caught instanceof ApiError && caught.status === 401) { onUnauthorized(); return; } setError(`Could not save bill: ${caught instanceof Error ? caught.message : 'save failed'}`); setRetry(() => () => submit({ preventDefault() {} } as FormEvent)); }
  };

  const toggle = async (rule: RecurringTransaction) => {
    try { const updated = await updateRecurring(rule.id, { active: !rule.active }); onChange(rules.map((item) => item.id === rule.id ? updated : item)); }
    catch (caught) { if (caught instanceof ApiError && caught.status === 401) { onUnauthorized(); return; } setError(`Could not update bill: ${caught instanceof Error ? caught.message : 'save failed'}`); setRetry(() => () => toggle(rule)); }
  };
  const remove = async (rule: RecurringTransaction) => {
    onChange(rules.filter((item) => item.id !== rule.id));
    scheduleUndo('Bill deleted', () => onChange(rules), async () => { await deleteRecurring(rule.id); }, 'Could not delete bill');
  };

  return <section className="recurring-panel">
    <div className="panel-title-row"><div><p className="quiet-label">Recurring</p><h2>Bills & subscriptions</h2></div><button className="pill-button add-recurring" type="button" onClick={() => { setForm(emptyForm()); setEditingId(null); setError(''); }}><Icon name="plus" size={16} />Add</button></div>
    {error && <p className="inline-error" role="alert">{error} {retry && <button className="retry-inline" onClick={() => void retry()}>Try again</button>}</p>}
    {rules.length === 0 ? <p className="empty-copy">No recurring payments yet.</p> : <div className="recurring-list">{[...rules].sort((a, b) => (nextCharge(a)?.key ?? '9999-12-31').localeCompare(nextCharge(b)?.key ?? '9999-12-31')).map((rule) => <div className={`recurring-row${rule.active ? '' : ' paused'}`} key={rule.id}><span className="transaction-category-icon"><Icon name={categoryIcon[rule.category]} size={18} /></span><span className="transaction-copy"><strong>{rule.active ? nextCharge(rule)?.label ?? 'No upcoming charge' : 'Paused'}</strong><small>{rule.note || categoryLabel[rule.category]}</small></span><span className="recurring-amount">${Number(rule.amount).toFixed(2)}</span><button type="button" className="icon-button recurring-action" aria-label={rule.active ? 'Pause bill' : 'Resume bill'} onClick={() => void toggle(rule)}><Icon name={rule.active ? 'pause' : 'play'} size={17} /></button><button type="button" className="icon-button recurring-action" aria-label="Edit bill" onClick={() => { setForm(toForm(rule)); setEditingId(rule.id); setError(''); }}><Icon name="edit" size={17} /></button><button type="button" className="icon-button recurring-action" aria-label="Delete bill" onClick={() => void remove(rule)}><Icon name="delete" size={17} /></button></div>)}</div>}
    {form && <form className="recurring-form" onSubmit={submit}><div className="recurring-form-heading"><strong>{editingId ? 'Edit subscription' : 'Add recurring payment'}</strong><button type="button" className="icon-button recurring-close" aria-label="Close form" onClick={() => setForm(null)}><Icon name="close" /></button></div><div className="recurring-fields"><label>Amount<input type="number" min="0.01" step="0.01" value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} /></label><label>Type<select value={form.type} onChange={(event) => setForm({ ...form, type: event.target.value as TxType })}><option value="EXPENSE">Expense</option><option value="INCOME">Income</option></select></label><label>Day of month<input type="number" min="1" max="31" value={form.dayOfMonth} onChange={(event) => setForm({ ...form, dayOfMonth: event.target.value })} /></label><label>Start date<input type="date" value={form.startDate} onChange={(event) => setForm({ ...form, startDate: event.target.value })} /></label><label>End date (optional)<input type="date" value={form.endDate} onChange={(event) => setForm({ ...form, endDate: event.target.value })} /></label><label className="recurring-note">Label<input value={form.note} onChange={(event) => setForm({ ...form, note: event.target.value })} /></label></div><CategoryChips categories={CATEGORIES} selectedCategory={form.category} onSelect={(category) => setForm({ ...form, category })} /><div className="recurring-form-actions"><button type="button" className="pill-button secondary" onClick={() => setForm(null)}>Cancel</button><button type="submit" className="pill-button">Save</button></div></form>}
  </section>;
}
