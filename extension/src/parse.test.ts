import { expect, test } from "bun:test";

import { parseCommand } from "./parse";

test("finds words after m y|n|c", () => {
  const s = "gm @bettrbot0 m y bitcoin 100k";
  expect(parseCommand(s)).toEqual({ words: "bitcoin 100k", start: s.indexOf("bitcoin"), end: s.length });
  expect(parseCommand("@bettrbot0 M N fed cuts")?.words).toBe("fed cuts");
  expect(parseCommand("@bettrbot0 m c sol  ")).toEqual({ words: "sol", start: 15, end: 20 });
});

test("ignores codes, short input, amounts and other commands", () => {
  expect(parseCommand("@bettrbot0 m y K7Q2")).toBeNull();
  expect(parseCommand("@bettrbot0 m y K7Q2 $10")).toBeNull();
  expect(parseCommand("@bettrbot0 m y b")).toBeNull();
  expect(parseCommand("@bettrbot0 buy sol")).toBeNull();
  expect(parseCommand("@someoneelse m y bitcoin")).toBeNull();
});
