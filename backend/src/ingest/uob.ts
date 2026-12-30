import { cleanedCounterparty, normalizedBody, singaporeDate, type ParsedAlert } from './types';

const months: Record<string, number> = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };
const clock = (value: string, meridiem?: string) => {
  let [hour, minute] = value.split(':').map(Number);
  if (meridiem?.toUpperCase() === 'PM' && hour !== 12) hour += 12;
  if (meridiem?.toUpperCase() === 'AM' && hour === 12) hour = 0;
  return [hour, minute] as const;
};

export const parseUobAlert = (body: string, _ownerName = '', receivedAt = new Date().toISOString()): ParsedAlert => {
  const text = normalizedBody(body);
  if (/your PayNow transfer to .+ is successful\b/i.test(text) || /\be(?:Statement|Document)(?:\(s\)|s)?\b.{0,80}? (?:is|are) ready for viewing/i.test(text) || /\bdeclined\b|\bstatement notice\b/i.test(text)) return { status: 'ignored' };
  const sent = text.match(/You made(?:\/scheduled)? a PayNow transfers? of SGD\s*([\d,]+\.\d{2}) to (.+?)(?:\s*\((?:NRIC\/FIN|UEN) ending [A-Z0-9]+\))? (?:from your a\/c ending [A-Z0-9]+|on your a\/c ending [A-Z0-9]+) at (\d{1,2}:\d{2})(AM|PM) SGT, (\d{1,2}) ([A-Za-z]{3}) (\d{2}|\d{4})\./i);
  if (sent) {
    const [, amount, counterparty, time, meridiem, dayText, monthText, yearText] = sent;
    const month = months[monthText.toUpperCase()];
    const [hour, minute] = clock(time, meridiem);
    const occurredAt = month ? singaporeDate(Number(dayText), month, yearText.length === 2 ? 2000 + Number(yearText) : Number(yearText), hour, minute) : null;
    return occurredAt ? { status: 'created', amount: Number(amount.replace(/,/g, '')), type: 'EXPENSE', counterparty: cleanedCounterparty(counterparty), occurredAt } : { status: 'unparsed' };
  }
  const received = text.match(/You have received SGD\s*([\d,]+\.\d{2}) in your PayNow-linked account ending [A-Z0-9]+ on (\d{1,2})-([A-Za-z]{3})-(\d{4}) (\d{1,2}:\d{2})(AM|PM)\./i);
  if (received) {
    const [, amount, day, monthText, year, time, meridiem] = received;
    const month = months[monthText.toUpperCase()];
    const [hour, minute] = clock(time, meridiem);
    const occurredAt = month ? singaporeDate(Number(day), month, Number(year), hour, minute) : null;
    return occurredAt ? { status: 'created', amount: Number(amount.replace(/,/g, '')), type: 'INCOME', counterparty: 'PayNow received', occurredAt } : { status: 'unparsed' };
  }
  return { status: 'unparsed' };
};
