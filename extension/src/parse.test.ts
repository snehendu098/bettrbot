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

test("isComplete matches full command shapes only", () => {
  for (const ok of [
    "@bettrbot0 s b BONK 0.1",
    "gm @bettrbot0 s s $WIF 1000",
    "@bettrbot0 p l SOL 10 5x",
    "@bettrbot0 p s btc $25 3x phx",
    "@bettrbot0 p c SOL pac",
  ])
    expect(isComplete(ok)).toBe(true);
  for (const bad of ["@bettrbot0 s b BONK", "@bettrbot0 p l SOL 10", "s b BONK 0.1", "@bettrbot0 x"])
    expect(isComplete(bad)).toBe(false);
});

test("parseCommand reads values", () => {
  expect(parseCommand("@bettrbot0 s b $BONK 0.1")).toEqual({ kind: "spot", verb: "b", subject: "BONK", amount: { unit: "sol", value: 0.1 }, waits: false });
  expect(parseCommand("@bettrbot0 s b BONK $10 lim0.00002")).toMatchObject({ amount: { unit: "usd", value: 10 }, waits: true });
  expect(parseCommand("@bettrbot0 s s BONK all")).toMatchObject({ amount: { unit: "pct", value: 100 } });
  expect(parseCommand("@bettrbot0 d b BONK 1 4 1h")).toEqual({ kind: "dca", subject: "BONK", sol: 1, buys: 4, every: 3600 });
  expect(parseCommand("@bettrbot0 p s btc $25 3x phx")).toEqual({ kind: "perp", side: "s", coin: "BTC", margin: 25, lev: 3 });
  expect(amountOf("$12.5")).toBe(12.5);
  expect(amountOf("0")).toBeNull();
  expect(amountOf("abc")).toBeNull();
});

test("new grammar: accepted, as the server's to_command prints it", () => {
  for (const ok of [
    "s b BONK $10",
    "s s BONK all",
    "s s BONK 50%",
    "s s BONK 1000 slip2%",
    "s b BONK 0.1 slip2% lim0.00002 tp0.00004 sl0.00001",
    "s b BONK 0.1 mc1m",
    "s b BONK 0.1 mc2.5b tp0.00004",
    "s x BONK",
    "s b this 0.1",
    "p l SOL 10 5x tp+20% sl-10%",
    "p s BTC 10 3x lim90000 ts3% phx",
    "p l SOL 10 5x tp20% sl52",
    "p t SOL tp+20%",
    "p c SOL 50%",
    "p x SOL pac",
    "d b BONK 1 4 1h",
    "d b this 0.5 48 7d",
    "d x BONK",
    "bal",
    "pos",
    "pnl",
    "orders",
    "help",
    "copy",
    "copy 0.5x",
    "copy $5",
  ])
    expect([ok, isComplete(`@bettrbot0 ${ok}`)]).toEqual([ok, true]);
});

test("new grammar: rejected like the server", () => {
  for (const bad of [
    "s s BONK $10", // $ only on buys
    "s b BONK 10%",
    "s s BONK 10 lim1", // waits/exits are buys only
    "s b BONK 0.1 lim1 mc1m", // lim and mc can't be combined
    "s b BONK 0.1 tp1 tp2",
    "s b BONK 0.1 slip60%",
    "s b BONK 0.1 foo",
    "s x BONK 1",
    "p l SOL 10 5x ts50%", // trail < 50%
    "p l SOL 10 5x tp100%",
    "p t SOL", // needs an exit
    "p t SOL lim50",
    "p c SOL lim50",
    "d b BONK 1 1 1h", // 2–48 buys
    "d b BONK 1 49 1h",
    "d b BONK 1 4 4m", // 5m–7d
    "d b BONK 1 4 8d",
    "d b BONK 1 4",
    "copy 11x",
    "copy 0.05x",
    "copy 2",
    "bal now",
  ])
    expect([bad, isComplete(`@bettrbot0 ${bad}`)]).toEqual([bad, false]);
});

test("context for the new commands", () => {
  expect(ctx("@bettrbot0 d")).toMatchObject({ kind: "template", q: "d" });
  expect(ctx("@bettrbot0 co")).toMatchObject({ kind: "template", q: "co" });
  expect(ctx("@bettrbot0 s x bo")).toMatchObject({ kind: "token", q: "bo" });
  expect(ctx("@bettrbot0 d b BONK ")).toMatchObject({ kind: "hint", text: "Total SOL to spend, e.g. 1" });
  expect(ctx("@bettrbot0 d b BONK 1 4 ")).toMatchObject({ kind: "hint" });
  expect(ctx("@bettrbot0 s b BONK $1")).toMatchObject({ kind: "amount", slot: "buy", q: "$1" });
  expect(ctx("@bettrbot0 s b BONK 0.1 ")).toMatchObject({ kind: "option", product: "buy", subject: "BONK", used: [] });
  expect(ctx("@bettrbot0 s b BONK 0.1 lim1 sli")).toMatchObject({ kind: "option", used: ["lim"], q: "sli" });
  expect(ctx("@bettrbot0 s s BONK all ")).toMatchObject({ kind: "option", product: "sell" });
  expect(ctx("@bettrbot0 p l SOL 10 5x ")).toMatchObject({ kind: "option", product: "perp", subject: "SOL", side: "l", used: [] });
  expect(ctx("@bettrbot0 p s sol 10 5x tp+20% ")).toMatchObject({ kind: "option", side: "s", used: ["tp"] });
  expect(ctx("@bettrbot0 p t SOL ")).toMatchObject({ kind: "option", product: "exits" });
  expect(ctx("@bettrbot0 p t so")).toMatchObject({ kind: "perp", q: "SO" });
  expect(ctx("@bettrbot0 copy ")).toMatchObject({ kind: "hint" });
});
