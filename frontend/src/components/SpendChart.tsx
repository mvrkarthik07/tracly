import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { area, curveMonotoneX, line } from 'd3-shape';
import { dayLabel, exactDollars, monthLabel } from '../utils/format';
import { usualLabelY, type SpendingModel } from '../utils/spending';

type Props = { model: SpendingModel; inspectedDay: string | null; onInspect: (day: string | null) => void };
type Point = { x: number; y: number };
const TOP = 30, AXIS = 30, EDGE = 8;
const path = line<Point>().x((point) => point.x).y((point) => point.y).curve(curveMonotoneX);

const layOut = (model: SpendingModel, width: number, height: number) => {
  const bottom = height - AXIS, last = model.days.length - 1, max = Math.max(1, ...model.projected, ...(model.usual ?? []));
  const x = (index: number) => EDGE + index / last * (width - 2 * EDGE), y = (value: number) => bottom - value / max * (bottom - TOP);
  return { bottom, last, x, y, today: model.days.findIndex((day) => day.key === model.today) };
};
type Layout = ReturnType<typeof layOut>;

// Everything that stays the same while a day is being inspected.
const Lines = memo(function Lines({ model, layout, width }: { model: SpendingModel; layout: Layout; width: number }) {
  const { bottom, last, x, y, today } = layout;
  const points = (values: number[]) => values.map((value, index) => ({ x: x(index), y: y(value) }));
  const projected = points(model.projected), usual = model.usual && points(model.usual), spent = projected.slice(0, today + 1);
  const underLabel = (line: Point[]) => line.filter((_, index) => x(index + 1) >= width - EDGE - 44).map((point) => point.y);
  const ticks = [...new Set([0, Math.round(last / 3), Math.round(last * 2 / 3), last])];
  return <g className="chart-lines">
    <path d={area<Point>().x((point) => point.x).y0(bottom).y1((point) => point.y).curve(curveMonotoneX)(spent) ?? ''} fill="url(#spend-fill)" />
    {usual && <><path d={path(usual) ?? ''} className="usual-line" /><text x={width - EDGE} y={usualLabelY(underLabel(usual), underLabel(projected), bottom)} textAnchor="end">Usual</text></>}
    <path d={path(projected.slice(today)) ?? ''} className="forecast-line" />
    <path d={path(spent) ?? ''} className="actual-line" />
    {ticks.map((index) => <text key={index} x={index === 0 ? 0 : index === last ? width : x(index)} y={bottom + 24} textAnchor={index === 0 ? 'start' : index === last ? 'end' : 'middle'}>{last > 31 ? monthLabel(model.days[index].key) : dayLabel(model.days[index].key)}</text>)}
  </g>;
});

export function SpendChart({ model, inspectedDay, onInspect }: Props) {
  const ref = useRef<SVGSVGElement>(null);
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => { const { width, height } = ref.current!.getBoundingClientRect(); setSize({ width, height }); }, []);
  useEffect(() => {
    const observer = new ResizeObserver(([{ contentRect }]) => setSize((size) => size.width === contentRect.width && size.height === contentRect.height ? size : { width: contentRect.width, height: contentRect.height }));
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  const layout = useMemo(() => layOut(model, width, height), [model, width, height]);
  const { last, today, x, y, bottom } = layout;
  const found = inspectedDay ? model.days.findIndex((day) => day.key === inspectedDay) : -1;
  const selected = found < 0 ? today : found;
  const inspect = (index: number) => onInspect(model.days[Math.max(0, Math.min(last, index))].key);
  const inspectAt = (event: PointerEvent<SVGSVGElement>) => { const bounds = event.currentTarget.getBoundingClientRect(); inspect(Math.round((event.clientX - bounds.left - EDGE) / (bounds.width - 2 * EDGE) * last)); };
  return <svg ref={ref} className={`spend-chart tone-${model.status ?? 'usual'}`} role="slider" tabIndex={0} aria-label="Spending by day" aria-valuemin={0} aria-valuemax={last} aria-valuenow={selected} aria-valuetext={`${dayLabel(model.days[selected].key)}, ${exactDollars(model.projected[selected])} ${selected > today ? 'projected' : 'spent'}`}
    onPointerDown={(event) => { if (event.pointerType !== 'mouse') event.currentTarget.setPointerCapture(event.pointerId); inspectAt(event); }}
    onPointerMove={(event) => { if (event.buttons || event.pointerType === 'mouse') inspectAt(event); }}
    onPointerUp={(event) => { if (event.pointerType !== 'mouse') onInspect(null); }} onPointerCancel={() => onInspect(null)} onPointerLeave={() => onInspect(null)} onBlur={() => onInspect(null)}
    onKeyDown={(event) => {
      const next = { ArrowLeft: selected - 1, ArrowDown: selected - 1, ArrowRight: selected + 1, ArrowUp: selected + 1, Home: 0, End: last }[event.key];
      if (next !== undefined) { event.preventDefault(); inspect(next); } else if (event.key === 'Escape') onInspect(null);
    }}>
    <defs><linearGradient id="spend-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="currentColor" stopOpacity=".22" /><stop offset="100%" stopColor="currentColor" stopOpacity="0" /></linearGradient></defs>
    {width > 0 && <>
      <Lines key={`${model.start}${model.days.length}`} model={model} layout={layout} width={width} />
      {found >= 0 && <line x1={x(selected)} x2={x(selected)} y1={TOP - 10} y2={bottom} className="inspect-line" />}
      <circle cx={x(selected)} cy={y(model.projected[selected])} r="6" className="chart-dot" />
    </>}
  </svg>;
}
