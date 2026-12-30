import type { Transaction } from '../api/client';
import { CATEGORIES, type Category } from '../constants/categories.ts';
import { guessQuickAddCategory } from './quickAddParser.ts';

const duplicatePrefix = /^possible duplicate:\s*/i;
export const isPossibleDuplicate = (note: string | null) => duplicatePrefix.test(note ?? '');
export const cleanName = (note: string | null) => (note ?? '').replace(duplicatePrefix, '').trim();

const companySuffix = /[\s,]+(?:\(S\)|PTE\.?|LTD\.?|LIMITED|LLP)$/;
// Banks send names in capitals. Only what is shown changes; the stored name stays as it was sent.
export const shopName = (note: string | null) => {
  const stored = cleanName(note);
  if (/[a-z]/.test(stored)) return stored;
  let name = stored.replace(/_+/g, ' ').trim();
  while (companySuffix.test(name)) name = name.replace(companySuffix, '');
  if (/^PTE\.?$/.test(name)) name = stored;
  // Words without a vowel, such as MRT or KFC, are initials.
  return name.replace(/[A-Z]+(?:'[A-Z]+)?/g, (word) => word.length > 1 && !/[AEIOUY]/.test(word) && !/^LTD$/.test(word) ? word : word[0] + word.slice(1).toLowerCase());
};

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
