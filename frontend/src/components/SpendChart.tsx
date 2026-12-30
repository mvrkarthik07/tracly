import { useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import { area, curveMonotoneX, line } from 'd3-shape';
import type { SpendDay, SpendingModel } from '../utils/spending';

type Props = { model: SpendingModel; period: string; category?: string; inspectedDay: string | null; onInspect: (day: string | null) => void };
const W = 720, H = 286, TOP = 18, BOTTOM = 226;
const dayLabel = (key: string) => new Intl.DateTimeFormat('en', { timeZone: 'UTC', month: 'short', day: 'numeric' }).format(new Date(`${key}T12:00:00Z`));

export function SpendChart({ model, period, category, inspectedDay, onInspect }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [pulse, setPulse] = useState(0);
  const signature = `${period}:${category ?? 'all'}:${model.spent}:${model.days.length}`;
  useEffect(() => { setPulse((value) => value + 1); }, [signature]);
  const data = useMemo(() => {
    const days = model.days, count = Math.max(1, days.length - 1), todayIndex = Math.max(0, days.findIndex((day) => day.key === model.today));
    const usual = model.usual;
    const usualToday = usual?.[todayIndex] ?? 0;
    const projected = model.projected;
    const max = Math.max(1, ...days.map((day) => day.running), ...projected, ...(usual ?? []));
    const y = (value: number) => BOTTOM - (value / max) * (BOTTOM - TOP);
    const x = (index: number) => (index / count) * W;
    const points = (values: number[]) => values.map((value, index) => ({ x: x(index), y: y(value) }));
    const actual = points(days.slice(0, todayIndex + 1).map((day) => day.running));
    const actualLine = line<{ x: number; y: number }>().x((point) => point.x).y((point) => point.y).curve(curveMonotoneX)(actual) ?? '';
    const fill = area<{ x: number; y: number }>().x((point) => point.x).y0(BOTTOM).y1((point) => point.y).curve(curveMonotoneX)(actual) ?? '';
    const usualLine = usual ? line<{ x: number; y: number }>().x((point) => point.x).y((point) => point.y).curve(curveMonotoneX)(points(usual)) ?? '' : '';
    const forecastLine = line<{ x: number; y: number }>().x((point) => point.x).y((point) => point.y).curve(curveMonotoneX)(points(projected).slice(todayIndex)) ?? '';
    const selectedIndex = inspectedDay ? Math.max(0, days.findIndex((day) => day.key === inspectedDay)) : todayIndex;
    const selectedDay = days[selectedIndex] ? { ...days[selectedIndex], running: selectedIndex <= todayIndex ? days[selectedIndex].running : projected[selectedIndex] } : days[todayIndex];
    return { days, todayIndex, x, y, actualLine, fill, usualLine, forecastLine, selectedIndex, selectedDay, max, usual };
  }, [model, inspectedDay]);
  const color = model.status === 'under' ? 'var(--teal)' : model.status === 'over' ? 'var(--red)' : 'var(--text)';
  const pickDay = (event: PointerEvent<SVGSVGElement>) => {
    const bounds = svgRef.current?.getBoundingClientRect(); if (!bounds) return;
    const x = ((event.clientX - bounds.left) / bounds.width) * W;
    const index = Math.max(0, Math.min(data.days.length - 1, Math.round((x / W) * (data.days.length - 1))));
    onInspect(data.days[index]?.key ?? null);
  };
  const labels = [0, Math.round((data.days.length - 1) / 3), Math.round((data.days.length - 1) * 2 / 3), data.days.length - 1].filter((index, indexOf, all) => all.indexOf(index) === indexOf);
  const indexByKeyboard = (delta: number) => onInspect(data.days[Math.max(0, Math.min(data.days.length - 1, data.selectedIndex + delta))]?.key ?? null);
  const selected = data.selectedDay ?? ({ key: model.today, amount: 0, running: 0 } as SpendDay);
  return <div className="spend-chart-wrap">
    <svg ref={svgRef} className="spend-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${period} spending trend`} tabIndex={0} onPointerDown={(event) => { if (event.pointerType !== 'mouse') event.currentTarget.setPointerCapture(event.pointerId); pickDay(event); }} onPointerMove={(event) => { if (event.buttons || event.pointerType === 'mouse') pickDay(event); }} onPointerUp={() => onInspect(null)} onPointerCancel={() => onInspect(null)} onPointerLeave={(event) => { if (event.pointerType === 'mouse' && !event.buttons) onInspect(null); }} onKeyDown={(event) => { if (event.key === 'ArrowLeft') { event.preventDefault(); indexByKeyboard(-1); } if (event.key === 'ArrowRight') { event.preventDefault(); indexByKeyboard(1); } if (event.key === 'Escape') onInspect(null); }} onKeyUp={(event) => { if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') onInspect(null); }} style={{ color }}>
      <defs><linearGradient id="spend-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="currentColor" stopOpacity=".28" /><stop offset="100%" stopColor="currentColor" stopOpacity="0" /></linearGradient><filter id="spend-glow" x="-200%" y="-200%" width="500%" height="500%"><feGaussianBlur stdDeviation="7" /></filter></defs>
      <g key={signature} className="chart-transition"><path d={data.fill} fill="url(#spend-fill)" className="chart-shape" />
      {data.usualLine && <><path d={data.usualLine} className="usual-line chart-shape" /><text x={W - 3} y={data.y(data.usual?.[data.usual.length - 1] ?? 0) - 8} textAnchor="end" className="usual-label">Usual</text></>}
      <path d={data.forecastLine} className="forecast-line chart-shape" />
      <path d={data.actualLine} className="actual-line chart-shape" />
      </g>
      <circle cx={data.x(data.todayIndex)} cy={data.y(model.spent)} r="11" fill="currentColor" opacity=".2" filter="url(#spend-glow)" pointerEvents="none" />
      <circle cx={data.x(data.todayIndex)} cy={data.y(model.spent)} r="7" fill="currentColor" className={`inspect-dot${pulse ? ' pulse-once' : ''}`} key={pulse} />
      {inspectedDay && <><line x1={data.x(data.selectedIndex)} x2={data.x(data.selectedIndex)} y1={TOP} y2={BOTTOM} className="inspect-line" /><circle cx={data.x(data.selectedIndex)} cy={data.y(selected.running)} r="6" fill="currentColor" className="inspect-dot" /></>}
      {labels.map((index) => <text key={index} x={data.x(index)} y="270" textAnchor={index === 0 ? 'start' : index === data.days.length - 1 ? 'end' : 'middle'} className="date-label">{dayLabel(data.days[index].key)}</text>)}
    </svg>
    <span className="chart-selected-caption">{dayLabel(selected.key)} · ${selected.running.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {selected.key > model.today ? 'projected' : 'spent so far'}</span>
  </div>;
}
