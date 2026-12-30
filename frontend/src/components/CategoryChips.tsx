import { useMemo } from 'react';
import type { Transaction } from '../api/client';
import { CATEGORIES, type Category } from '../constants/categories';
import { CATEGORY_ICONS, CATEGORY_LABELS } from '../constants/categoryDisplay';
import { Icon } from './Icon';


type Props = { selectedCategory: Category | null; onSelect: (category: Category) => void; transactions?: Transaction[]; categories?: readonly Category[] };

export function CategoryChips({ selectedCategory, onSelect, transactions = [], categories }: Props) {
  const chipCategories = useMemo(() => {
    if (categories) return [...categories];
    const counts = new Map<Category, number>();
    for (const transaction of transactions) {
      if (CATEGORIES.includes(transaction.category as Category)) {
        const category = transaction.category as Category;
        counts.set(category, (counts.get(category) ?? 0) + 1);
      }
    }
    return [...CATEGORIES].sort((left, right) => (counts.get(right) ?? 0) - (counts.get(left) ?? 0));
  }, [categories, transactions]);

  return <div className="category-chips" role="group" aria-label="Category">{chipCategories.map((category) => <button type="button" className="category-chip" aria-pressed={selectedCategory === category} key={category} onClick={() => onSelect(category)}><Icon name={CATEGORY_ICONS[category]} size={16} />{CATEGORY_LABELS[category]}</button>)}</div>;
}
