import { expect, test } from "bun:test";

import { ago } from "./format";
import { isSolanaAddress } from "./wallet";

test("base58 address check", () => {
  expect(isSolanaAddress("So11111111111111111111111111111111111111112")).toBe(true);
  expect(isSolanaAddress(" 9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM ")).toBe(true);
  expect(isSolanaAddress("0WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM")).toBe(false); // 0 isn't base58
  expect(isSolanaAddress("short")).toBe(false);
});

test("relative time", () => {
  const now = Date.parse("2026-12-15T12:00:00Z");
  expect(ago("2026-12-15T11:59:30Z", now)).toBe("1m");
  expect(ago("2026-12-15T07:00:00Z", now)).toBe("5h");
  expect(ago("2026-12-12T12:00:00Z", now)).toBe("3d");
});
