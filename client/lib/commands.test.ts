import { expect, test } from "bun:test";

import { num, perpCancel, perpClose, perpOpen, perpTpsl, positive, predictClose, spotBuy, spotSell } from "./commands";

test("perp opens: market, limit, TP/SL", () => {
  expect(perpOpen({ side: "long", symbol: "SOL", margin: 5, leverage: 3 })).toBe("p l SOL 5 3x");
  expect(perpOpen({ side: "short", symbol: "SOL", margin: 5, leverage: 3, limit: 56.2 })).toBe("p s SOL 5 3x lim56.2");
  expect(perpOpen({ side: "long", symbol: "SOL", margin: 5, leverage: 3, limit: 56, tp: 60, sl: 52 })).toBe("p l SOL 5 3x lim56 tp60 sl52");
  expect(perpOpen({ side: "long", symbol: "SOL", margin: 2.5, leverage: 10, sl: 50.25 })).toBe("p l SOL 2.5 10x sl50.25");
});

test("close, cancel, tp/sl", () => {
  expect(perpClose("SOL", 100)).toBe("p c SOL");
  expect(perpClose("SOL", 25)).toBe("p c SOL 25%");
  expect(predictClose("6Q2M")).toBe("m c 6Q2M");
  expect(perpCancel("SOL")).toBe("p x SOL");
  expect(perpTpsl("SOL", 60, 52)).toBe("p t SOL tp60 sl52");
  expect(perpTpsl("SOL", undefined, 52)).toBe("p t SOL sl52");
  expect(perpTpsl("SOL")).toBeNull();
});

test("spot buy/sell", () => {
  expect(spotBuy("DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", 0.05)).toBe("s b DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263 0.05");
  expect(spotSell("BONK", "50%")).toBe("s s BONK 50%");
  expect(spotSell("BONK", 1000)).toBe("s s BONK 1000");
});

test("numbers are plain decimals; inputs parse positive only", () => {
  expect(num(0.0000018)).toBe("0.0000018");
  expect(num(0.1 + 0.2)).toBe("0.3");
  expect(positive("1.5")).toBe(1.5);
  expect(positive("")).toBeUndefined();
  expect(positive("-1")).toBeUndefined();
  expect(positive("abc")).toBeUndefined();
});
