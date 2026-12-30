import { FormEvent, useState } from 'react';
import type { NewTransaction, Transaction } from '../api/client';
import type { Category } from '../constants/categories';
import { CategoryChips } from './CategoryChips';
import { enqueue } from '../db/offlineQueue';
import { guessQuickAddCategory, parseQuickAdd, QuickAddError } from '../utils/quickAddParser';
import { singaporeDay } from '../utils/spending';

type Props = { transactions: Transaction[]; onAdded: () => void };
const singaporeToday = () => singaporeDay(new Date());

export function QuickAdd({ transactions, onAdded }: Props) {
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<Category | null>(null);
  const [date, setDate] = useState(singaporeToday);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    let parsed;
    try {
      parsed = parseQuickAdd(value);
    } catch (caught) {
      setError(caught instanceof QuickAddError ? caught.message : 'Enter a valid amount and name.');
      return;
    }
    try {
      const category = selectedCategory ?? parsed.category;
      const clientId = crypto.randomUUID();
      const occurredAt = new Date(`${date}T12:00:00+08:00`).toISOString();
      const payload: NewTransaction = { ...parsed, category, clientId, occurredAt };
      await enqueue([{ operation: 'create', payload }]);
      setValue(''); setSelectedCategory(null); setError('');
      onAdded();
    } catch (caught) { setError(`Could not save payment: ${caught instanceof Error ? caught.message : 'save failed'}`); }
  };
  const handleInput = (nextValue: string) => {
    setValue(nextValue);
    setError('');
    setSelectedCategory(nextValue.trim() ? guessQuickAddCategory(nextValue) : null);
  };
  return <form className="sheet-form" onSubmit={submit}>
    <div className="sheet-body">
      <input className="quick-add-input" aria-label="Amount and name" value={value} onChange={(event) => handleInput(event.target.value)} placeholder="12.50 lunch" autoComplete="off" enterKeyHint="done" data-autofocus />
      {error && <p className="form-error" role="alert">{error}</p>}
      <CategoryChips transactions={transactions} selectedCategory={selectedCategory} onSelect={setSelectedCategory} />
      <label className="field inline">Date<input type="date" value={date} max={singaporeToday()} required onChange={(event) => setDate(event.target.value)} /></label>
    </div>
    <div className="sheet-actions"><button type="submit" className="pill-button" disabled={!value.trim()}>Add payment</button></div>
  </form>;
}
