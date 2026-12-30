import { useState } from 'react';
import type { Transaction } from '../api/client';
import { CATEGORIES, type Category } from '../constants/categories';
import { CATEGORY_ICONS, CATEGORY_LABELS } from '../constants/categoryDisplay';
import { dayLabel, exactDollars } from '../utils/format';
import { isPossibleDuplicate, shopName } from '../utils/names';
import { singaporeDay } from '../utils/spending';
import { Icon } from './Icon';

type Props = { queue: Transaction[]; onCategory: (id: string, category: Category) => void; onConfirm: (transactions: Transaction[]) => void; onDelete: (id: string) => void };

export function ReviewCard({ queue, onCategory, onConfirm, onDelete }: Props) {
  const [choosing, setChoosing] = useState<string | null>(null);
  const transaction = queue[0], category = transaction.category as Category, duplicate = isPossibleDuplicate(transaction.note);
  // A possible duplicate is only confirmed on its own, with its warning on screen.
  const certain = queue.filter(({ note }) => !isPossibleDuplicate(note));
  const open = choosing === transaction.id;
  return <section className="card review-card" aria-labelledby="review-title">
    <div className="card-heading"><h2 id="review-title">{queue.length} to check</h2>{certain.length > 1 && <button className="text-button" onClick={() => onConfirm(certain)}>Confirm {certain.length === queue.length ? 'all' : `the other ${certain.length}`}</button>}</div>
    <div className="review-item" key={transaction.id}>
      <div className="row"><span className="row-copy"><strong>{shopName(transaction.note) || 'Imported payment'}</strong><small>{dayLabel(singaporeDay(new Date(transaction.occurredAt)))}</small></span><Amount transaction={transaction} /></div>
      {duplicate && <p className="review-warning"><Icon name="warning" size={16} />Possible duplicate of a payment you added</p>}
      <button className="filter-chip" aria-expanded={open} aria-label={`Category: ${CATEGORY_LABELS[category]}. Change`} onClick={() => setChoosing(open ? null : transaction.id)}><Icon name={CATEGORY_ICONS[category]} size={16} />{CATEGORY_LABELS[category]}<Icon name="chevron" size={14} /></button>
      {open && <div className="category-chips" role="group" aria-label="Category">{CATEGORIES.map((item) => <button key={item} className="category-chip" aria-pressed={item === category} onClick={() => { onCategory(transaction.id, item); setChoosing(null); }}><Icon name={CATEGORY_ICONS[item]} size={16} />{CATEGORY_LABELS[item]}</button>)}</div>}
      <div className="review-actions"><button className="pill-button" onClick={() => onConfirm([transaction])}>Confirm</button>{duplicate && <button className="pill-button secondary danger" onClick={() => onDelete(transaction.id)}>Delete</button>}</div>
    </div>
  </section>;
}

export function Amount({ transaction }: { transaction: Transaction }) {
  const income = transaction.type === 'INCOME';
  return <span className={`row-amount${income ? ' income' : ''}`}>{income ? '+' : ''}{exactDollars(Number(transaction.amount))}</span>;
}
