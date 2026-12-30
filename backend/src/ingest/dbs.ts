import { cleanedCounterparty, inferredDate, normalizedLines, singaporeDate, type ParsedAlert } from './types';

export const parseDbsAlert = (body: string, receivedAt: string): ParsedAlert => {
  const text = normalizedLines(body);
  if (/\bdeclined\b|\bstatement\s+notice\b/i.test(text)) return { status: 'ignored' };
  const received = text.match(/You have received SGD\s*([\d,]+\.\d{2})\s+via PayNow on\s+(\d{1,2}) ([A-Za-z]{3}) (\d{4}) (\d{1,2}:\d{2}) SGT\.\s+From:\s*(.+?)\s+To:\s*Your DBS\/ ?POSB account ending [A-Z0-9]+/i);
  if (received) {
    const [, amount, day, monthText, year, time, from] = received;
    const month = new Date(`${monthText} 1, ${year}`).getMonth() + 1;
    const [hour, minute] = time.split(':').map(Number);
    const occurredAt = singaporeDate(Number(day), month, Number(year), hour, minute);
    if (!occurredAt) return { status: 'unparsed' };
    return { status: 'created', amount: Number(amount.replace(/,/g, '')), type: 'INCOME', counterparty: cleanedCounterparty(from), occurredAt };
  }
  const outgoing = text.match(/Date & Time:\s*(\d{1,2})\s*([A-Za-z]{3})\s*(\d{1,2}:\d{2})(?:\s*\(SGT\)|\s+SGT)?\s+Amount:\s*(?:SGD\s*|S\$)([\d,]+\.\d{2})\s+From:\s*(.+?)\s+To:\s*(.+)/i);
  if (!outgoing) return { status: 'unparsed' };
  const [, day, monthText, time, amount, , to] = outgoing;
  const month = new Date(`${monthText} 1, 2000`).getMonth() + 1;
  const occurredAt = inferredDate(Number(day), month, time, receivedAt);
  if (!occurredAt) return { status: 'unparsed' };
  return { status: 'created', amount: Number(amount.replace(/,/g, '')), type: 'EXPENSE', counterparty: cleanedCounterparty(to), occurredAt };
};
