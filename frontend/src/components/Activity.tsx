import { useEffect, useMemo, useRef, useState } from 'react';
import type { Transaction } from '../api/client';
import type { Category } from '../constants/categories';
import { CATEGORY_ICONS, CATEGORY_LABELS } from '../constants/categoryDisplay';
import { dayLabel, exactDollars, longDayLabel } from '../utils/format';
import { cleanName, shopName } from '../utils/names';
import { dailyBarHeights, singaporeDay, type SpendDay } from '../utils/spending';
import { Icon } from './Icon';
import { Amount } from './ReviewCard';

const PAGE = 30;
type Props = { transactions: Transaction[]; days: SpendDay[]; today: string; category?: Category; onClearCategory: () => void; onEdit: (transaction: Transaction) => void; onRefresh: () => void; refreshing: boolean };

export function Activity({ transactions, days, today, category, onClearCategory, onEdit, onRefresh, refreshing }: Props) {
  const [search, setSearch] = useState('');
  const [day, setDay] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const more = useRef<HTMLButtonElement>(null);
  const query = search.trim().toLocaleLowerCase();
  const matches = useMemo(() => transactions.filter((item) => !item.needsReview && (!category || item.category === category) && (!day || singaporeDay(new Date(item.occurredAt)) === day)
    && (!query || `${cleanName(item.note)} ${shopName(item.note)} ${CATEGORY_LABELS[item.category as Category] ?? ''}`.toLocaleLowerCase().includes(query))).sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)), [transactions, category, day, query]);
  const groups = useMemo(() => {
    const byDay = new Map<string, Transaction[]>();
    for (const item of matches.slice(0, limit)) { const key = singaporeDay(new Date(item.occurredAt)), items = byDay.get(key); if (items) items.push(item); else byDay.set(key, [item]); }
    return [...byDay];
  }, [matches, limit]);
  const hasMore = matches.length > limit;
  useEffect(() => { setLimit(PAGE); }, [category, day, query]);
  // A new observer after each page, so it fires again when the button is still in view.
  useEffect(() => {
    if (!hasMore) return;
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) setLimit((value) => value + PAGE); }, { rootMargin: '400px' });
    observer.observe(more.current!);
    return () => observer.disconnect();
  }, [hasMore, limit]);
  const heights = useMemo(() => dailyBarHeights(days.map(({ amount }) => amount)), [days]);
  const chosen = day && days.find(({ key }) => key === day);
  const title = (key: string) => key === today ? 'Today' : key === singaporeDay(new Date(Date.parse(today) - 86400000)) ? 'Yesterday' : longDayLabel(key);
  return <div className="activity">
    <div className="activity-top"><h1>Activity</h1><button className="icon-button" aria-label="Refresh" disabled={refreshing} onClick={onRefresh}><Icon name="refresh" /></button></div>
    <label className="search"><Icon name="search" size={18} /><input type="search" aria-label="Search payments" placeholder="Search" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
    <section className="card daily" aria-labelledby="daily-title"><div className="card-heading"><h2 id="daily-title">{chosen ? dayLabel(chosen.key) : 'Each day this month'}</h2>{chosen && <button className="filter-chip" aria-label="Show every day" onClick={() => setDay(null)}>{chosen.amount ? exactDollars(chosen.amount) : 'Nothing spent'}<Icon name="close" size={16} /></button>}</div>
      <div className="daily-bars">{days.map(({ key, amount }, index) => { const date = Number(key.slice(-2)); return <button key={key} aria-pressed={day === key} aria-label={`${dayLabel(key)}, ${amount ? exactDollars(amount) : 'nothing'} spent`} onClick={() => setDay(day === key ? null : key)}><span className="bar-track"><span className="bar" style={{ height: `${heights[index].height}%` }} /></span><small aria-hidden="true">{key === today || (date === 1 || date % 5 === 0) && Number(today.slice(-2)) - date > 1 ? date : ''}</small></button>; })}</div>
    </section>
    {category && <button className="filter-chip" aria-label={`Show all categories instead of ${CATEGORY_LABELS[category]}`} onClick={onClearCategory}>{CATEGORY_LABELS[category]}<Icon name="close" size={16} /></button>}
    {groups.map(([key, items]) => <section className="activity-day" key={key}><h2>{title(key)}</h2><div className="card list">{items.map((item) => <PaymentRow key={item.id} transaction={item} onEdit={onEdit} />)}</div></section>)}
    {!matches.length && <p className="empty">{query ? `No payments match “${search.trim()}”.` : day ? 'Nothing on this day.' : 'No payments here yet.'}</p>}
    {hasMore && <button ref={more} className="pill-button secondary show-more" onClick={() => setLimit((value) => value + PAGE)}>Show more</button>}
  </div>;
}

function PaymentRow({ transaction, onEdit }: { transaction: Transaction; onEdit: (transaction: Transaction) => void }) {
  const category = transaction.category as Category, label = CATEGORY_LABELS[category] ?? transaction.category, name = shopName(transaction.note);
  return <button className="row" onClick={() => onEdit(transaction)}><span className="row-icon"><Icon name={CATEGORY_ICONS[category] ?? 'other'} size={18} /></span><span className="row-copy"><strong>{name || label}</strong>{name && <small>{label}</small>}</span><Amount transaction={transaction} /></button>;
}
