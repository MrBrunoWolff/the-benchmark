export function splitBill(totalCents, people) {
  if (!Number.isSafeInteger(totalCents) || totalCents < 0) {
    throw new RangeError('totalCents must be a nonnegative safe integer');
  }
  if (!Number.isSafeInteger(people) || people < 1 || people > 10000) {
    throw new RangeError('people must be a positive safe integer <= 10000');
  }
  const base = Math.floor(totalCents / people);
  const remainder = totalCents - base * people;
  const shares = new Array(people).fill(base);
  for (let i = 0; i < remainder; i++) shares[i] = base + 1;
  return shares;
}