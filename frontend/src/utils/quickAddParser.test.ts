import assert from 'node:assert/strict';
import test from 'node:test';
import { guessQuickAddCategory, parseQuickAdd } from './quickAddParser.ts';

test('ambiguous quick-add text falls back to OTHER and preserves the note', () => {
  const parsed = parseQuickAdd('-8.20 something completely ambiguous');
  assert.equal(parsed.category, 'OTHER');
  assert.equal(parsed.note, 'something completely ambiguous');
});

test('amount can come before or after the note, with an optional dollar sign', () => {
  for (const input of ['$12.50 lunch', '12.50 lunch', 'lunch 12.50']) {
    const parsed = parseQuickAdd(input);
    assert.equal(parsed.amount, 12.5);
    assert.equal(parsed.note, 'lunch');
    assert.equal(parsed.category, 'FOOD');
    assert.equal(parsed.type, 'EXPENSE');
  }
});

test('a leading plus marks income', () => {
  const parsed = parseQuickAdd('+420 tutoring');
  assert.equal(parsed.amount, 420);
  assert.equal(parsed.type, 'INCOME');
  assert.equal(parsed.note, 'tutoring');
});

test('category can be guessed before an amount is complete', () => {
  assert.equal(guessQuickAddCategory('lunch'), 'FOOD');
  assert.equal(guessQuickAddCategory('metro fare'), 'TRANSPORT');
});

test('a count in the name is not taken as the amount', () => {
  for (const [input, amount, note] of [['2 coffees 5.60', 5.6, '2 coffees'], ['lunch for 2 $18', 18, 'lunch for 2'], ['12 lunch', 12, 'lunch'], ['5.60 2 coffees', 5.6, '2 coffees']] as const) {
    const parsed = parseQuickAdd(input);
    assert.deepEqual([parsed.amount, parsed.note], [amount, note]);
  }
});
