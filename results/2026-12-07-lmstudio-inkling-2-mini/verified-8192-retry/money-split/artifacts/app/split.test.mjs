import assert from 'node:assert/strict';
import { splitBill } from './split.mjs';

// Sum equals total, shares differ by at most one cent, earlier people get remainder first
for (const [total, people] of [[0, 1], [1, 3], [100, 3], [101, 7], [99999, 13], [123456789, 10000], [5, 2], [10, 4]]) {
  const shares = splitBill(total, people);
  assert.equal(shares.length, people);
  assert.equal(shares.reduce((a, b) => a + b, 0), total);
  for (const s of shares) assert.ok(Number.isInteger(s) && s >= 0);
  const max = Math.max(...shares), min = Math.min(...shares);
  assert.ok(max - min <= 1);
  // earlier people receive remainder cents first
  for (let i = 0; i < shares.length; i++) {
    if (i < total % people) assert.equal(shares[i], Math.floor(total / people) + 1);
    else assert.equal(shares[i], Math.floor(total / people));
  }
}

// Invalid inputs throw RangeError
for (const [t, p] of [[-1, 2], [1.5, 2], [NaN, 2], [Infinity, 2], [Number.MAX_SAFE_INTEGER + 1, 2], [10, 0], [10, -1], [10, 10001], [10, 2.5], [10, NaN], ['10', 2], [10, '2']]) {
  assert.throws(() => splitBill(t, p), RangeError);
}
// boundary valid inputs
assert.deepEqual(splitBill(0, 1), [0]);
assert.equal(splitBill(Number.MAX_SAFE_INTEGER, 10000).length, 10000);
assert.equal(splitBill(Number.MAX_SAFE_INTEGER, 10000).reduce((a, b) => a + b, 0), Number.MAX_SAFE_INTEGER);

console.log('all tests passed');
