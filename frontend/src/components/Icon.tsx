import type { SVGProps } from 'react';

export type IconName = 'home' | 'activity' | 'bills' | 'plus' | 'chevron' | 'close' | 'sun' | 'moon' | 'lock' | 'food' | 'transport' | 'shopping' | 'entertainment' | 'health' | 'income' | 'other' | 'edit' | 'delete' | 'pause' | 'play' | 'spark' | 'arrow-up' | 'arrow-down' | 'wifi';
const paths: Record<IconName, React.ReactNode> = {
  home: <><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z" /></>,
  activity: <><path d="M3 12h4l3-8 4 16 3-8h4" /></>,
  bills: <><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" /><path d="M9 8h6M9 12h6" /></>,
  plus: <><path d="M12 5v14M5 12h14" /></>,
  chevron: <><path d="m9 18 6-6-6-6" /></>,
  close: <><path d="m6 6 12 12M18 6 6 18" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" /></>,
  moon: <><path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5 8.5 8.5 0 1 0 20.5 14.5Z" /></>,
  lock: <><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></>,
  food: <><path d="M7 3v7m4-7v7M7 7h4m-2 3v11M17 3v18m0-18c2 2 3 5 3 8h-3" /></>,
  transport: <><path d="M5 16h14l-1-8H6zM7 8l1-4h8l1 4M7 16v3m10-3v3" /><circle cx="8" cy="13" r=".7" /><circle cx="16" cy="13" r=".7" /></>,
  shopping: <><path d="M4 8h16l-1 13H5zM9 8a3 3 0 0 1 6 0" /></>,
  entertainment: <><rect x="3" y="5" width="18" height="14" rx="3" /><path d="m10 9 5 3-5 3z" /></>,
  health: <><path d="M12 21s-8-4.5-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 6.5-8 11-8 11Z" /><path d="M8.5 12h7M12 8.5v7" /></>,
  income: <><path d="M12 19V5m-6 6 6-6 6 6" /><path d="M4 21h16" /></>,
  other: <><circle cx="12" cy="12" r="8" /><path d="M12 8v4m0 4h.01" /></>,
  edit: <><path d="m4 16-.8 4.8L8 20l11-11-4-4zM13.5 6.5l4 4" /></>,
  delete: <><path d="M4 7h16m-10 4v6m4-6v6M6 7l1 14h10l1-14M9 7V4h6v3" /></>,
  pause: <><path d="M8 5v14m8-14v14" /></>,
  play: <><path d="m8 5 11 7-11 7z" /></>,
  spark: <><path d="m12 3 1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z" /></>,
  'arrow-up': <><path d="M12 19V5m-6 6 6-6 6 6" /></>,
  'arrow-down': <><path d="M12 5v14m6-6-6 6-6-6" /></>,
  wifi: <><path d="M3 9a14 14 0 0 1 18 0M6 12a9 9 0 0 1 12 0m-9 3a4 4 0 0 1 6 0m-3 4h.01" /></>,
};

export function Icon({ name, size = 20, ...props }: { name: IconName; size?: number } & SVGProps<SVGSVGElement>) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>{paths[name]}</svg>;
}
