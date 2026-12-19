import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { splitBill } from "./split.mjs";

describe("splitBill", () => {
  it("splits evenly when divisible", () => {
    assert.deepEqual(splitBill(100, 4), [25, 25, 25, 25]);
    assert.deepEqual(splitBill(0, 3), [0, 0, 0]);
    assert.deepEqual(splitBill(42, 1), [42]);
  });

  it("gives remainder cents to earlier people first", () => {
    assert.deepEqual(splitBill(100, 3), [34, 33, 33]);
    assert.deepEqual(splitBill(101, 4), [26, 25, 25, 25]);
    assert.deepEqual(splitBill(1, 3), [1, 0, 0]);
    assert.deepEqual(splitBill(2, 5), [1, 1, 0, 0, 0]);
    assert.deepEqual(splitBill(10, 4), [3, 3, 2, 2]);
  });

  it("sums exactly and differs by at most one cent", () => {
    const cases = [
      [0, 1],
      [0, 10000],
      [1, 10000],
      [999, 7],
      [12345, 100],
      [Number.MAX_SAFE_INTEGER, 3],
      [Number.MAX_SAFE_INTEGER, 10000],
      [Number.MAX_SAFE_INTEGER, 1],
    ];
    for (const [total, people] of cases) {
      const shares = splitBill(total, people);
      assert.equal(shares.length, people);
      assert.ok(shares.every((s) => Number.isSafeInteger(s) && s >= 0));
      assert.equal(
        shares.reduce((a, b) => a + b, 0),
        total,
        `sum for (${total}, ${people})`,
      );
      // For MAX_SAFE_INTEGER the plain reduce above is still exact
      // because partial sums stay <= MAX_SAFE_INTEGER.
      assert.ok(Math.max(...shares) - Math.min(...shares) <= 1);
      // Non-increasing: remainder cents go first.
      for (let i = 1; i < shares.length; i++) {
        assert.ok(shares[i - 1] >= shares[i]);
      }
    }
  });

  it("accepts boundary values", () => {
    assert.equal(splitBill(0, 10000).length, 10000);
    assert.deepEqual(splitBill(Number.MAX_SAFE_INTEGER, 2), [
      4503599627370496,
      4503599627370495,
    ]);
  });

  it("throws RangeError for invalid totalCents", () => {
    const bad = [-1, -100, 1.5, NaN, Infinity, -Infinity, "100", null, undefined, true, {}, [], 10n];
    for (const value of bad) {
      assert.throws(() => splitBill(value, 2), RangeError, `totalCents=${String(value)}`);
    }
  });

  it("throws RangeError for invalid people", () => {
    const bad = [0, -1, -100, 10001, 2.5, NaN, Infinity, "2", null, undefined, true, {}, [], 2n];
    for (const value of bad) {
      assert.throws(() => splitBill(100, value), RangeError, `people=${String(value)}`);
    }
  });

  it("throws RangeError when both are invalid / missing", () => {
    assert.throws(() => splitBill(), RangeError);
    assert.throws(() => splitBill(-1, 0), RangeError);
  });
});
