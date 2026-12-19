export function splitBill(totalCents, people) {
  if (!Number.isSafeInteger(totalCents) || totalCents < 0) {
    throw new RangeError("totalCents must be a nonnegative safe integer");
  }
  if (!Number.isSafeInteger(people) || people <= 0 || people > 10000) {
    throw new RangeError(
      "people must be a positive safe integer no greater than 10000",
    );
  }

  // Use BigInt for the division/remainder so results stay exact even
  // for totalCents near Number.MAX_SAFE_INTEGER.
  const base = Number(BigInt(totalCents) / BigInt(people));
  const remainder = Number(BigInt(totalCents) % BigInt(people));

  const shares = new Array(people);
  for (let i = 0; i < people; i++) {
    shares[i] = base + (i < remainder ? 1 : 0);
  }
  return shares;
}
