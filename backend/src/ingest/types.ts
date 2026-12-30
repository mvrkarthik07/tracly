export type ParsedAlert = { status: 'ignored' } | { status: 'unparsed' } | { status: 'created'; amount: number; type: 'INCOME' | 'EXPENSE'; counterparty: string; occurredAt: Date };

export const normalizedBody = (body: string) => body.replace(/\s+/g, ' ').trim();

export const singaporeDate = (day: number, month: number, year: number, hour: number, minute: number) => {
  const value = new Date(Date.UTC(year, month - 1, day, hour - 8, minute));
  const parts = new Intl.DateTimeFormat('en', { timeZone: 'Asia/Singapore', year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(value);
  const dateParts = Object.fromEntries(parts.map(({ type, value: part }) => [type, Number(part)]));
  if (dateParts.year !== year || dateParts.month !== month || dateParts.day !== day) return null;
  return value;
};

export const inferredDate = (day: number, month: number, time: string, receivedAt: string) => {
  const [hour, minute] = time.split(':').map(Number);
  const received = new Date(receivedAt);
  if (Number.isNaN(received.getTime())) return null;
  const receivedYear = Number(new Intl.DateTimeFormat('en', { timeZone: 'Asia/Singapore', year: 'numeric' }).format(received));
  let value = singaporeDate(day, month, receivedYear, hour, minute);
  if (!value) return null;
  if (value.getTime() - received.getTime() > 2 * 86400000) value = singaporeDate(day, month, receivedYear - 1, hour, minute);
  return value;
};

export const cleanedCounterparty = (value: string) => value.replace(/\s*\([^)]*(?:ending|account|a\/c|mobile)[^)]*\)/gi, '').replace(/\s+/g, ' ').trim();

export const ignoredCounterparty = (counterparty: string, ownerName: string, configured: string) => {
  const name = counterparty.trim().toLocaleLowerCase();
  const owner = ownerName.trim().toLocaleLowerCase();
  return Boolean(owner && (name === owner || (name.length >= 20 && owner.startsWith(name)))) || configured.split(',').some((item) => item.trim().toLocaleLowerCase() === name && name.length > 0);
};
