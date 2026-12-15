import { expect, test } from "bun:test";

import { shareText, toBaseUnits } from "./units";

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

test("shareText: exact share of a balance, floored to decimals", () => {
  expect(shareText(0.018297, 50, 9)).toBe("0.0091485");
  expect(shareText(0.018297, 100, 9)).toBe("0.018297");
  expect(shareText(0.018297, 50, 6)).toBe("0.009148"); // floored, never rounded up
  expect(shareText(0.018297, 25, 6)).toBe("0.004574");
  expect(shareText(1250000, 25, 5)).toBe("312500");
  expect(shareText(0.1 + 0.2, 100, 9)).toBe("0.3"); // float noise gone
  expect(shareText(0.000001, 25, 6)).toBe("0");
});
