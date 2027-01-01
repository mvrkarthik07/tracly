export type ParsedAlert = { status: 'ignored' } | { status: 'unparsed' } | { status: 'created'; amount: number; type: 'INCOME' | 'EXPENSE'; counterparty: string; occurredAt: Date };

// Gmail's plain text writes bold as *text*. Labels go first, since their closing asterisk can follow a space: "*From: *NAME".
// DBS received alerts also put a space after the opening one: "* From:* NAME". That form counts only at the start of a line.
// Other asterisks go only as a pair around whole words, so names such as A*STAR and PAYPAL *SHOP keep theirs.
const withoutBold = (body: string) => body
  .replace(/(?:(?<![A-Z0-9])\*|(?<=^[^\S\n]*)\*[^\S\n]+)((?:Transaction Ref|Date & Time|Amount|From|To)[^\S\n]*:?)[^\S\n]*\*/gim, '$1 ')
  .replace(/(?<![A-Z0-9*])\*+(?=[^\s*])([^\n]*?[^\s*])\*+(?![A-Z0-9*])|(?<=SGD)\*+([\d,.]+)\*+/gi, '$1$2');

export const normalizedBody = (body: string) => withoutBold(body).replace(/\s+/g, ' ').trim();
// Keeps line breaks, so a value ends where its line ends.
export const normalizedLines = (body: string) => withoutBold(body).replace(/\r\n?/g, '\n').replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').trim();
// The DBS and PayLah footers, for a body that arrives on one line.
const footer = /\s+(?:To view (?:your )?transactions?\b|If unauthori[sz]ed\b|Didn.t expect these funds\b|Please call (?:our )?DBS\b|Thank you for banking\b).*$/i;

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

export const cleanedCounterparty = (value: string) => value.replace(footer, '').replace(/\s*\([^)]*(?:ending|account|a\/c|mobile)[^)]*\)/gi, '').replace(/\s+/g, ' ').trim();

export const ignoredCounterparty = (counterparty: string, ownerName: string, configured: string) => {
  const name = counterparty.trim().toLocaleLowerCase();
  const owner = ownerName.trim().toLocaleLowerCase();
  return Boolean(owner && (name === owner || (name.length >= 20 && owner.startsWith(name)))) || configured.split(',').some((item) => item.trim() && name.includes(item.trim().toLocaleLowerCase()));
};
