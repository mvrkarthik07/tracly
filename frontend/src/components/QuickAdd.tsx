import { FormEvent, useEffect, useState } from 'react';
import type { NewTransaction, Transaction } from '../api/client';
import type { Category } from '../constants/categories';
import { CategoryChips } from './CategoryChips';
import { enqueue } from '../db/offlineQueue';
import { guessQuickAddCategory, parseQuickAdd, QuickAddError } from '../utils/quickAddParser';
import { singaporeDay } from '../utils/spending';
import { Icon } from './Icon';

type Props = { transactions: Transaction[]; onAdded: () => void };
const singaporeToday = () => singaporeDay(new Date());

export function QuickAdd({ transactions, onAdded }: Props) {
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [retryable, setRetryable] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<Category | null>(null);
  const [date, setDate] = useState(singaporeToday);
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => { window.removeEventListener('online', handleOnline); window.removeEventListener('offline', handleOffline); };
  }, []);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    let parsed;
    try {
      parsed = parseQuickAdd(value);
    } catch (caught) {
      setRetryable(false);
      setError(caught instanceof QuickAddError ? caught.message : 'Enter a valid amount and name.');
      return;
    }
    try {
      const category = selectedCategory ?? parsed.category;
      const clientId = crypto.randomUUID();
      const occurredAt = new Date(`${date}T12:00:00+08:00`).toISOString();
      const payload: NewTransaction = { ...parsed, category, clientId, occurredAt };
      await enqueue([{ operation: 'create', payload }]);
      setValue(''); setSelectedCategory(null); setError(''); setRetryable(false);
      onAdded();
    } catch (caught) { setRetryable(true); setError(`Could not save payment: ${caught instanceof Error ? caught.message : 'save failed'}`); }
  };
  const handleInput = (nextValue: string) => {
    setValue(nextValue);
    setError('');
    setRetryable(false);
    setSelectedCategory(nextValue.trim() ? guessQuickAddCategory(nextValue) : null);
  };
  return <form className="quick-add" onSubmit={submit}>
    <p className="quick-add-status"><span className="quick-add-status-dot" aria-hidden="true" />{isOnline ? 'Ready to sync' : 'Saved for later'}</p>
    <div className="quick-add-row"><input aria-label="Payment amount and name" value={value} onChange={(event) => handleInput(event.target.value)} placeholder="12.50 lunch" autoComplete="off" autoFocus /><button type="submit" aria-label="Save payment" disabled={value.trim().length === 0}><Icon name="plus" /></button></div>
    <label className="payment-date">Date<input aria-label="Payment date" type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label>
    <CategoryChips transactions={transactions} selectedCategory={selectedCategory} onSelect={setSelectedCategory} />
    <div className="quick-add-divider" aria-hidden="true" />
    {error && <div className="payment-save-error" role="alert"><span>{error}</span>{retryable && <button type="submit" className="pill-button">Try again</button>}</div>}
  </form>;
}
