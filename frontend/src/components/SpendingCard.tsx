import { useState } from 'react';
import type { Category } from '../constants/categories';
import { CATEGORY_LABELS } from '../constants/categoryDisplay';
import { dayLabel, dollars, exactDollars } from '../utils/format';
import type { SpendingModel, SpendingPeriod } from '../utils/spending';
import { Icon } from './Icon';
import { SpendChart } from './SpendChart';

const PERIODS: SpendingPeriod[] = ['Week', 'Month', 'Year'];
type Props = { model: SpendingModel; period: SpendingPeriod; onPeriod: (period: SpendingPeriod) => void; category?: Category; onClearCategory: () => void };

// The inspected day lives here so that dragging draws only the headline and the chart.
export function SpendingCard({ model, period, onPeriod, category, onClearCategory }: Props) {
  const [inspectedDay, setInspectedDay] = useState<string | null>(null);
  const index = inspectedDay ? model.days.findIndex((day) => day.key === inspectedDay) : -1;
  const amount = index < 0 ? model.spent : model.projected[index];
  const [whole, cents] = exactDollars(amount).split('.');
  const when = index < 0 ? `Spent this ${period.toLowerCase()}` : `${model.days[index].key > model.today ? 'Expected by' : 'Spent by'} ${dayLabel(model.days[index].key)}`;
  return <section className="spending" aria-label="Spending summary">
    {category && <button className="filter-chip" aria-label={`Show all categories instead of ${CATEGORY_LABELS[category]}`} onClick={onClearCategory}>{CATEGORY_LABELS[category]}<Icon name="close" size={16} /></button>}
    <p className="spend-when">{when}</p>
    <h1 className="spend-total">{whole}<span>.{cents}</span></h1>
    <p className="spend-pace">{model.status && <span className={`pace tone-${model.status}`}>{model.status === 'usual' ? 'About usual' : <><Icon name={model.status === 'over' ? 'arrow-up' : 'arrow-down'} size={14} />{dollars(model.difference)} {model.status} usual</>}</span>}<span>Heading for {dollars(model.forecast)}</span></p>
    <SpendChart model={model} inspectedDay={inspectedDay} onInspect={setInspectedDay} />
    <div className="period-switch" role="group" aria-label="Period">{PERIODS.map((item) => <button key={item} aria-pressed={period === item} onClick={() => { setInspectedDay(null); onPeriod(item); }}>{item}</button>)}</div>
  </section>;
}
