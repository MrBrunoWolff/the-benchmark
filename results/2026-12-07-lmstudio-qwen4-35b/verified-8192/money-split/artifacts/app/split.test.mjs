import assert from 'node:assert/strict';
import { splitBill } from './split.mjs';

// Basic splits
assert.deepEqual(splitBill(100, 3), [34, 33, 33]);
assert.deepEqual(splitBill(10, 2), [5, 5]);
assert.deepEqual(splitBill(0, 5), [0, 0, 0, 0, 0]);
assert.deepEqual(splitBill(1, 1), [1]);
assert.deepEqual(splitBill(1, 10000), [1, ...Array(9999).fill(0)]);

// Sum invariant and max diff of 1 cent, across many cases
for (let total = 0; total <= 500; total++) {
  for (const p of [1, 2, 3, 7, 100, 10000]) {
    const shares = splitBill(total, p);
    assert.equal(shares.length, p);
    assert.equal(shares.reduce((a, b) => a + b, 0), total);
    assert.ok(Math.max(...shares) - Math.min(...shares) <= 1);
    assert.ok(shares.every(Number.isSafeInteger));
  }
}

// Remainder goes to earlier people first
const s = splitBill(10, 3);
assert.deepEqual(s, [4, 3, 3]);

// Invalid inputs throw RangeError
for (const bad of [-1, 1.5, NaN, Infinity, -Infinity, '100', null, undefined, {}, 2n]) {
  assert.throws(() => splitBill(bad, 3), RangeError, `totalCents=${String(bad)}`);
}
for (const bad of [0, -1, 1.5, NaN, Infinity, '3', null, undefined, {}, 10001, 2n]) {
  assert.throws(() => splitBill(100, bad), RangeError, `people=${String(bad)}`);
}

// Boundary valid inputs
assert.equal(splitBill(Number.MAX_SAFE_INTEGER, 1)[0], Number.MAX_SAFE_INTEGER);
assert.equal(splitBill(10000, 10000).reduce((a, b) => a + b, 0), 10000);

console.log('all tests passed');