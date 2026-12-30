import type { NewTransaction } from '../api/client.ts';
import { CATEGORIES, KEYWORD_MAP, type Category } from '../constants/categories.ts';

export class QuickAddError extends Error { constructor(message: string) { super(message); this.name = 'QuickAddError'; } }

export const guessQuickAddCategory = (text: string): Category => {
  const words = new Set([...text.matchAll(/[A-Za-z0-9]+/g)].map(([word]) => word.toLowerCase()));
  return CATEGORIES.find((category) => KEYWORD_MAP[category].some((keyword) => words.has(keyword))) ?? 'OTHER';
};

type ParsedQuickAdd = Omit<NewTransaction, 'clientId' | 'category'> & { category: Category };

export const parseQuickAdd = (input: string): ParsedQuickAdd => {
  const trimmed = input.trim();
  const numbers = [...trimmed.matchAll(/(?:^|\s)([+-]?)(\$?)(\d+(?:\.\d{1,2})?)(?=\s|$)/g)];
  // "2 coffees 5.60" is $5.60: a number written as money wins over a plain count.
  const match = numbers.find(([text, sign, dollar]) => sign || dollar || text.includes('.')) ?? numbers[0];
  if (!match) throw new QuickAddError('Add an amount, like “12.50 lunch” or “lunch 12.50”.');
  const amount = Number(match[3]);
  if (!Number.isFinite(amount) || amount <= 0) throw new QuickAddError('Enter an amount greater than zero.');
  const remaining = `${trimmed.slice(0, match.index)} ${trimmed.slice((match.index ?? 0) + match[0].length)}`.replace(/\s+/g, ' ').trim();
  return { type: match[1] === '+' ? 'INCOME' : 'EXPENSE', amount, category: guessQuickAddCategory(remaining), ...(remaining ? { note: remaining } : {}) };
};
