import { FormEvent, useState } from 'react';
import { ApiError, createRecurring, type NewRecurringTransaction, type RecurringTransaction, type TxType } from '../api/client';
import { CATEGORIES, type Category } from '../constants/categories';
import { CATEGORY_ICONS, CATEGORY_LABELS } from '../constants/categoryDisplay';
import { dayLabel, exactDollars } from '../utils/format';
import { CategoryChips } from './CategoryChips';
import type { Change } from '../db/offlineQueue';
import { inTurn } from '../hooks/useSync';
import { singaporeDay } from '../utils/spending';
import { Icon } from './Icon';

type FormState = { amount: string; type: TxType; category: Category; note: string; dayOfMonth: string; startDate: string; endDate: string };
const today = () => singaporeDay(new Date());
const emptyForm = (): FormState => ({ amount: '', type: 'EXPENSE', category: 'OTHER', note: '', dayOfMonth: '1', startDate: today(), endDate: '' });
const toForm = (rule: RecurringTransaction): FormState => ({ amount: rule.amount, type: rule.type, category: rule.category, note: rule.note ?? '', dayOfMonth: String(rule.dayOfMonth), startDate: rule.startDate.slice(0, 10), endDate: rule.endDate?.slice(0, 10) ?? '' });
const nextCharge = (rule: RecurringTransaction) => {
  const todayKey = singaporeDay(new Date()), [year, month] = todayKey.split('-').map(Number);
  const dateInMonth = (y: number, m: number) => { const date = new Date(Date.UTC(y, m - 1, 1)); date.setUTCMonth(date.getUTCMonth() + 1, 0); return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(Math.min(rule.dayOfMonth, date.getUTCDate())).padStart(2, '0')}`; };
  let key = dateInMonth(year, month);
  if (key <= todayKey) { const nextMonth = new Date(Date.UTC(year, month, 1)); key = dateInMonth(nextMonth.getUTCFullYear(), nextMonth.getUTCMonth() + 1); }
  if (singaporeDay(new Date(rule.startDate)) > key || (rule.endDate && singaporeDay(new Date(rule.endDate)) < key)) return null;
  const diff = Math.round((new Date(`${key}T00:00:00Z`).getTime() - new Date(`${todayKey}T00:00:00Z`).getTime()) / 86400000);
  return { key, label: diff === 1 ? 'Tomorrow' : diff < 7 ? `In ${diff} days` : dayLabel(key) };
};
const upcoming = (rules: RecurringTransaction[]) => rules.map((rule) => ({ rule, next: rule.active ? nextCharge(rule) : null })).sort((a, b) => (a.next?.key ?? '9999').localeCompare(b.next?.key ?? '9999'));

type Props = { rules: RecurringTransaction[]; onSaved: (rule: RecurringTransaction) => void; onChange: (changes: Change[], message: string) => Promise<void>; onUnauthorized: () => void };
export function RecurringPanel({ rules, onSaved, onChange, onUnauthorized }: Props) {
  const [form, setForm] = useState<FormState | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const amount = Number(form?.amount);
    const dayOfMonth = Number(form?.dayOfMonth);
    if (!form || !Number.isFinite(amount) || amount < 0.01 || !Number.isInteger(dayOfMonth) || dayOfMonth < 1 || dayOfMonth > 31 || !form.startDate) { setError('Enter a valid amount, start date, and day from 1 to 31.'); return; }
    if (form.endDate && form.endDate <= form.startDate) { setError('The end date must be after the start date.'); return; }
    const payload: NewRecurringTransaction = { amount, type: form.type, category: form.category, note: form.note.trim(), dayOfMonth, startDate: form.startDate, endDate: form.endDate || null };
    if (editingId) {
      setForm(null); setEditingId(null); setError('');
      await onChange([{ operation: 'update-bill', transactionId: editingId, payload }], 'Bill updated');
      return;
    }
    setSaving(true);
    try {
      await inTurn(async () => onSaved(await createRecurring(payload)));
      setForm(null); setError('');
    } catch (caught) { if (caught instanceof ApiError && caught.status === 401) { onUnauthorized(); return; } setError(`Could not save bill: ${caught instanceof Error ? caught.message : 'save failed'}`); }
    finally { setSaving(false); }
  };
  const editing = rules.find((rule) => rule.id === editingId);
  const close = () => { setForm(null); setEditingId(null); setError(''); };
  const change = (operation: Change, message: string) => { close(); void onChange([operation], message); };

  if (form) return <form className="sheet-form" noValidate onSubmit={submit}>
    <div className="sheet-body">
      {error && <p className="form-error" role="alert">{error}</p>}
      <label className="field">Name<input value={form.note} onChange={(event) => setForm({ ...form, note: event.target.value })} /></label>
      <div className="field-pair"><label className="field">Amount<input inputMode="decimal" value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} /></label><label className="field">Day of month<input inputMode="numeric" value={form.dayOfMonth} onChange={(event) => setForm({ ...form, dayOfMonth: event.target.value })} /></label></div>
      <CategoryChips categories={CATEGORIES} selectedCategory={form.category} onSelect={(category) => setForm({ ...form, category })} />
      <div className="field-pair"><label className="field">Starts<input type="date" value={form.startDate} onChange={(event) => setForm({ ...form, startDate: event.target.value })} /></label><label className="field">Ends (optional)<input type="date" value={form.endDate} onChange={(event) => setForm({ ...form, endDate: event.target.value })} /></label></div>
      <label className="field">Type<select value={form.type} onChange={(event) => setForm({ ...form, type: event.target.value as TxType })}><option value="EXPENSE">Money out</option><option value="INCOME">Money in</option></select></label>
      {editing && <div className="bill-options"><button type="button" className="pill-button secondary" onClick={() => change({ operation: 'update-bill', transactionId: editing.id, payload: { active: !editing.active } }, editing.active ? 'Bill paused' : 'Bill resumed')}>{editing.active ? 'Pause' : 'Resume'}</button><button type="button" className="pill-button secondary danger" onClick={() => change({ operation: 'delete-bill', transactionId: editing.id }, 'Bill deleted')}>Delete</button></div>}
    </div>
    <div className="sheet-actions"><button type="button" className="pill-button secondary" onClick={close}>Back</button><button type="submit" className="pill-button" disabled={saving}>Save</button></div>
  </form>;
  return <div className="sheet-form">
    <div className="sheet-body">{rules.length === 0 ? <p className="empty">Add rent, phone plans and subscriptions. tracly records them for you on the day they are due.</p> : <div className="list">{upcoming(rules).map(({ rule, next }) => <button className={`row${rule.active ? '' : ' paused'}`} key={rule.id} onClick={() => { setForm(toForm(rule)); setEditingId(rule.id); }}><span className="row-icon"><Icon name={CATEGORY_ICONS[rule.category]} size={18} /></span><BillText rule={rule} when={rule.active ? next?.label ?? 'No upcoming charge' : 'Paused'} /></button>)}</div>}</div>
    <div className="sheet-actions"><button type="button" className="pill-button" onClick={() => { setForm(emptyForm()); setEditingId(null); }}>Add bill</button></div>
  </div>;
}

function BillText({ rule, when }: { rule: RecurringTransaction; when: string }) {
  return <><span className="row-copy"><strong>{rule.note || CATEGORY_LABELS[rule.category]}</strong><small>{when}</small></span><span className={`row-amount${rule.type === 'INCOME' ? ' income' : ''}`}>{rule.type === 'INCOME' ? '+' : ''}{exactDollars(Number(rule.amount))}</span></>;
}

export function ComingUp({ rules, onOpen }: { rules: RecurringTransaction[]; onOpen: () => void }) {
  const bills = upcoming(rules.filter((rule) => rule.type === 'EXPENSE')).filter(({ next }) => next).slice(0, 3);
  return <button className="card coming-up" onClick={onOpen}><span className="card-heading"><strong>Coming up</strong><Icon name="chevron" size={18} /></span>{bills.length ? <span className="bills">{bills.map(({ rule, next }) => <span className="row" key={rule.id}><BillText rule={rule} when={next!.label} /></span>)}</span> : <span className="empty">{rules.length ? 'No bills due. See all recurring payments.' : 'Add your regular bills to see them here.'}</span>}</button>;
}
