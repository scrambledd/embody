import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatDate, groupByMonth } from './dates.js';

test('formats dates in local time', () => {
  assert.equal(formatDate(new Date(2026, 8, 19, 13, 2)), 'Sat, 19 Sep at 13:02');
  assert.equal(formatDate(new Date(2026, 11, 2, 4, 8)), 'Wed, 2 Dec at 04:08');
});

test('groups by month, and shows the year only for earlier years', () => {
  const entries = [new Date(2027, 0, 3), new Date(2026, 11, 9), new Date(2026, 11, 2), new Date(2025, 11, 2)];
  const groups = groupByMonth(entries.map((date) => ({ created_at: date.toISOString() })), new Date(2027, 0, 5));
  assert.deepEqual(
    groups.map((group) => [group.label, group.entries.length]),
    [['January', 1], ['December 2026', 2], ['December 2025', 1]],
  );
});
