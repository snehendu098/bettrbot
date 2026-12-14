/** "1.5" with 6 decimals -> 1500000n. Throws on malformed input or excess precision (no silent rounding). */
export function toBaseUnits(amount: string, decimals: number): bigint {
  const s = amount.trim();
  if (!/^\d*\.?\d*$/.test(s) || s === "" || s === ".") throw new Error("Invalid amount");
  const [whole = "", frac = ""] = s.split(".");
  if (frac.length > decimals) throw new Error(`At most ${decimals} decimal places`);
  return BigInt((whole || "0") + frac.padEnd(decimals, "0"));
}
