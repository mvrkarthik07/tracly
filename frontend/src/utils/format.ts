const whole = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const cents = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
export const dollars = (value: number) => whole.format(Math.abs(value));
export const exactDollars = (value: number) => cents.format(Math.abs(value));

const shortDay = new Intl.DateTimeFormat('en', { timeZone: 'UTC', month: 'short', day: 'numeric' });
const longDay = new Intl.DateTimeFormat('en', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' });
const monthName = new Intl.DateTimeFormat('en', { timeZone: 'UTC', month: 'short' });
// These take a Singapore day such as 2026-12-31.
export const dayLabel = (key: string) => shortDay.format(new Date(key));
export const longDayLabel = (key: string) => longDay.format(new Date(key));
export const monthLabel = (key: string) => monthName.format(new Date(key));
