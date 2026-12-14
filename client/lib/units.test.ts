import { expect, test } from "bun:test";

import { toBaseUnits } from "./units";

test("converts UI amounts to base units exactly", () => {
  expect(toBaseUnits("1.5", 6)).toBe(1_500_000n);
  expect(toBaseUnits("0.000000001", 9)).toBe(1n);
  expect(toBaseUnits("12", 0)).toBe(12n);
  expect(toBaseUnits(".25", 2)).toBe(25n);
  expect(toBaseUnits("123456789.123456789", 9)).toBe(123_456_789_123_456_789n);
});

test("rejects bad input and excess precision", () => {
  expect(() => toBaseUnits("1.2345678", 6)).toThrow();
  expect(() => toBaseUnits("", 6)).toThrow();
  expect(() => toBaseUnits("1e5", 6)).toThrow();
  expect(() => toBaseUnits("-1", 6)).toThrow();
});
