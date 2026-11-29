import assert from 'node:assert/strict';
import test from 'node:test';
import { isFresh } from '../src/shared/airRules';

const now = new Date('2026-11-29T10:30:00.000Z');

test('accepts a recent provider time, not a fabricated fetch time', () => {
  assert.equal(isFresh('2026-11-29T09:30:00.000Z', now, 6), true);
  assert.equal(isFresh('2026-11-29T04:29:59.000Z', now, 6), false);
});

test('rejects invalid and implausibly future provider times', () => {
  assert.equal(isFresh('not-a-date', now, 6), false);
  assert.equal(isFresh('2026-11-29T10:46:00.000Z', now, 6), false);
  assert.equal(isFresh('2026-11-29T10:40:00.000Z', now, 6), true);
});
