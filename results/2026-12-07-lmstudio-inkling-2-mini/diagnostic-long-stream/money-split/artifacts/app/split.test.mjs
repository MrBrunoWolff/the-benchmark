import assert from 'node:assert/strict';
import { splitBill } from './split.mjs';

// Basic split with remainder
assert.deepEqual(splitBill(100, 3), [34, 33, 33]);
// Exact division
assert.deepEqual(splitBill(90, 3), [30, 30, 30]);
// Zero total
assert.deepEqual(splitBill(0, 4), [0, 0, 0, 0]);
// One person
assert.deepEqual(splitBill(12345, 1), [12345]);
// More people than cents
assert.deepEqual(splitBill(2, 5), [1, 1, 0, 0, 0]);
// Sum invariant and max-min <= 1 across many cases
for (const total of [0, 1, 7, 100, 999, 123456789]) {
  for (const people of [1, 2, 3, 7, 10, 100, 10000]) {
    const shares = splitBill(total, people);
    assert.equal(shares.length, people);
    assert.equal(shares.reduce((a, b) => a + b, 0), total);
    assert.ok(Math.max(...shares) - Math.min(...shares) <= 1);
    // earlier people get remainder cents first
    const base = Math.floor(total / people);
    for (let i = 0; i < people; i++) {
      assert.equal(shares[i], base + (i < total - base * people ? 1 : 0));
    }
  }
}
// Invalid inputs throw RangeError
for (const [t, p] of [[-1, 2], [1.5, 2], [NaN, 2], [Infinity, 2], [Number.MAX_SAFE_INTEGER + 1, 2],
                       [10, 0], [10, -1], [10, 10001], [10, 1.5], [10, NaN], [10, Infinity],
                       [10, Number.MAX_SAFE_INTEGER + 1]]) {
  assert.throws(() => splitBill(t, p), RangeError);
}
// Valid boundary: people = 10000 and total = MAX_SAFE_INTEGER
assert.equal(splitBill(Number.MAX_SAFE_INTEGER, 1)[0], Number.MAX_SAFE_INTEGER);
assert.equal(splitBill(5, 10000).length, 10000);
console.log('All tests passed');
