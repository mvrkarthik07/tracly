import type { Transaction } from '../api/client';
import { CATEGORIES, type Category } from '../constants/categories.ts';
import { guessQuickAddCategory } from './quickAddParser.ts';

const duplicatePrefix = /^possible duplicate:\s*/i;
export const isPossibleDuplicate = (note: string | null) => duplicatePrefix.test(note ?? '');
export const cleanName = (note: string | null) => (note ?? '').replace(duplicatePrefix, '').trim();

const nameKey = ({ type, note }: Transaction) => `${type} ${cleanName(note).toLocaleLowerCase()}`;
const isCategory = (value: string): value is Category => (CATEGORIES as readonly string[]).includes(value);

export const categoryGuesser = (transactions: Transaction[]) => {
  const confirmed = new Map<string, Transaction>();
  for (const transaction of transactions) {
    if (transaction.needsReview || !cleanName(transaction.note)) continue;
    const key = nameKey(transaction), latest = confirmed.get(key);
    if (!latest || transaction.occurredAt > latest.occurredAt) confirmed.set(key, transaction);
  }
  return (transaction: Transaction): Category => {
    const stored = isCategory(transaction.category) ? transaction.category : 'OTHER';
    const known = confirmed.get(nameKey(transaction))?.category;
    if (known && isCategory(known)) return known;
    if (transaction.type === 'INCOME') return stored;
    const guess = guessQuickAddCategory(cleanName(transaction.note));
    return guess === 'OTHER' || guess === 'INCOME' ? stored : guess;
  };
};
