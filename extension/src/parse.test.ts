import { expect, test } from "bun:test";

import { amountOf, isComplete, parseCommand, parseContext } from "./parse";

const ctx = (s: string) => parseContext(s);

test("templates right after the mention", () => {
  expect(ctx("@bettrbot0 ")).toMatchObject({ kind: "template", q: "" });
  expect(ctx("hey @bettrbot0 s")).toMatchObject({ kind: "template", q: "s", start: 15 });
  expect(ctx("@bettrbot0 s b")).toMatchObject({ kind: "template", q: "s b" });
  expect(ctx("@bettrbot0")).toBeNull();
  expect(ctx("@bettrbot01 s")).toBeNull();
  expect(ctx("no mention s b")).toBeNull();
});

test("spot token, then amount hint", () => {
  expect(ctx("@bettrbot0 s b bo")).toEqual({ kind: "token", q: "bo", start: 15, end: 17 });
  expect(ctx("@bettrbot0 s s $wif")).toMatchObject({ kind: "token", q: "wif" });
  expect(ctx("@bettrbot0 s b ")).toMatchObject({ kind: "hint" });
  expect(ctx("@bettrbot0 s b BONK ")).toMatchObject({ kind: "amount", slot: "buy", subject: "BONK", q: "" });
  expect(ctx("@bettrbot0 s s $wif 12")).toMatchObject({ kind: "amount", slot: "sell", subject: "wif", q: "12", start: 20 });
});

test("perps: coin, margin hint, leverage", () => {
  expect(ctx("@bettrbot0 p l ")).toMatchObject({ kind: "perp", q: "" });
  expect(ctx("@bettrbot0 p s so")).toMatchObject({ kind: "perp", q: "SO" });
  expect(ctx("@bettrbot0 p c et")).toMatchObject({ kind: "perp", q: "ET" });
  expect(ctx("@bettrbot0 p l SOL ")).toMatchObject({ kind: "amount", slot: "margin", subject: "SOL" });
  expect(ctx("@bettrbot0 p s SOL $2")).toMatchObject({ kind: "amount", slot: "margin", q: "$2" });
  expect(ctx("@bettrbot0 p l sol 10 ")).toMatchObject({ kind: "leverage", q: "", symbol: "SOL", side: "l", margin: 10 });
  expect(ctx("@bettrbot0 p s sol $abc ")).toMatchObject({ kind: "leverage", margin: null });
  expect(ctx("@bettrbot0 p l SOL 10 5")).toMatchObject({ kind: "leverage", q: "5", start: 22 });
});

test("predictions: multi-word search, then amount hint", () => {
  const t = "@bettrbot0 m y bitcoin 100k";
  expect(ctx(t)).toEqual({ kind: "market", q: "bitcoin 100k", start: 15, end: t.length });
  expect(ctx("@bettrbot0 m y K7Q2 ")).toMatchObject({ kind: "amount", slot: "stake", subject: "K7Q2", side: "y" });
  expect(ctx("@bettrbot0 m n k7q2 $5")).toMatchObject({ kind: "amount", slot: "stake", side: "n", q: "$5" });
  expect(ctx("@bettrbot0 m y K7Q2 $5 ")).toBeNull();
  expect(ctx("@bettrbot0 m c K7Q2")).toBeNull();
  expect(ctx("@bettrbot0 m c K7Q2 ")).toBeNull();
  expect(ctx("@bettrbot0 m c K7Q2 1")).toMatchObject({ kind: "hint", text: expect.stringContaining("no amount") });
});

test("isComplete matches full command shapes only", () => {
  for (const ok of [
    "@bettrbot0 s b BONK 0.1",
    "gm @bettrbot0 s s $WIF 1000",
    "@bettrbot0 p l SOL 10 5x",
    "@bettrbot0 p s btc $25 3x phx",
    "@bettrbot0 p c SOL pac",
    "@bettrbot0 m y K7Q2 $5",
    "@bettrbot0 m c K7Q2",
  ])
    expect(isComplete(ok)).toBe(true);
  for (const bad of ["@bettrbot0 s b BONK", "@bettrbot0 p l SOL 10", "@bettrbot0 m y K7Q2", "s b BONK 0.1", "@bettrbot0 x"])
    expect(isComplete(bad)).toBe(false);
});

test("parseCommand reads values", () => {
  expect(parseCommand("@bettrbot0 s b $BONK 0.1")).toEqual({ kind: "spot", verb: "b", subject: "BONK", amount: 0.1 });
  expect(parseCommand("@bettrbot0 p s btc $25 3x phx")).toEqual({ kind: "perp", side: "s", coin: "BTC", margin: 25, lev: 3 });
  expect(parseCommand("@bettrbot0 m y k7q2 $5")).toEqual({ kind: "predict", side: "y", code: "K7Q2", usd: 5 });
  expect(parseCommand("@bettrbot0 m c K7Q2 1")).toBeNull();
  expect(amountOf("$12.5")).toBe(12.5);
  expect(amountOf("0")).toBeNull();
  expect(amountOf("abc")).toBeNull();
});
