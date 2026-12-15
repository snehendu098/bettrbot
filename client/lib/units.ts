/** "1.5" with 6 decimals -> 1500000n. Throws on malformed input or excess precision (no silent rounding). */
export function toBaseUnits(amount: string, decimals: number): bigint {
  const s = amount.trim();
  if (!/^\d*\.?\d*$/.test(s) || s === "" || s === ".") throw new Error("Invalid amount");
  const [whole = "", frac = ""] = s.split(".");
  if (frac.length > decimals) throw new Error(`At most ${decimals} decimal places`);
  return BigInt((whole || "0") + frac.padEnd(decimals, "0"));
}

/**
 * `percent` of a balance as input text, floored to `decimals`, no float noise or trailing zeros:
 * (0.018297, 50, 9) -> "0.0091485", (0.018297, 100, 9) -> "0.018297".
 * The balance comes from the chain at `decimals`, so toFixed(decimals) recovers it exactly.
 */
export function shareText(balance: number, percent: number, decimals: number): string {
  const units = (BigInt(balance.toFixed(decimals).replace(".", "")) * BigInt(percent)) / BigInt(100);
  const s = units.toString().padStart(decimals + 1, "0");
  const whole = s.slice(0, s.length - decimals);
  const frac = s.slice(s.length - decimals).replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole;
}
