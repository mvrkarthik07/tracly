import { useState, type FormEvent } from 'react';
import type { NewTransaction, Transaction } from '../api/client';
import { CATEGORIES, type Category } from '../constants/categories';
import { cleanName } from '../utils/names';
import { CategoryChips } from './CategoryChips';

type Props = { transaction: Transaction; onSave: (payload: Partial<NewTransaction>) => void; onDelete: () => void };

export function EditPayment({ transaction, onSave, onDelete }: Props) {
  const [name, setName] = useState(() => cleanName(transaction.note));
  const [amount, setAmount] = useState(transaction.amount);
  const [category, setCategory] = useState(transaction.category as Category);
  const [error, setError] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const value = Number(amount);
    if (!Number.isFinite(value) || value < 0.01) { setError('Enter an amount greater than zero.'); return; }
    onSave({ amount: value, category, note: name.trim() });
  };
  return <form className="sheet-form" noValidate onSubmit={submit}>
    <div className="sheet-body">
      <label className="field">Amount<input inputMode="decimal" value={amount} aria-invalid={!!error} aria-describedby={error ? 'edit-error' : undefined} onChange={(event) => { setAmount(event.target.value); setError(''); }} /></label>
      {error && <p className="form-error" id="edit-error" role="alert">{error}</p>}
      <label className="field">Name<input value={name} onChange={(event) => setName(event.target.value)} /></label>
      <CategoryChips categories={CATEGORIES} selectedCategory={category} onSelect={setCategory} />
    </div>
    <div className="sheet-actions"><button type="button" className="pill-button secondary danger" onClick={onDelete}>Delete</button><button type="submit" className="pill-button">Save</button></div>
  </form>;
}
