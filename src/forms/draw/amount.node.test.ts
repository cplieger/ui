import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { numberIn, readAmount, writeAmount, type AmountOf } from "./amount.js";

describe("numberIn", () => {
  it.each<[string, number]>([
    ["1500", 1500],
    ["1,500", 1500],
    ["1,500.25", 1500.25],
    ["1,234,567", 1_234_567],
    ["1,5", 1.5],
    ["0,500", 0.5],
    [".5", 0.5],
    ["-3", -3],
    ["\u22123.5", -3.5],
    [" 7 ", 7],
    ["", Number.NaN],
    ["1e3", Number.NaN],
    ["1,50,0", Number.NaN],
    ["Infinity", Number.NaN],
    ["0x10", Number.NaN],
    ["7 apples", Number.NaN],
  ])("reads %j as %d", (text, n) => {
    expect(numberIn(text)).toBe(n);
  });

  it.each<[string, string, string, number]>([
    [".", ",", "1.500", 1500],
    [".", ",", "1.234.567,25", 1_234_567.25],
    [".", ",", "1,500", 1.5],
    [".", ",", "1.5", 1.5],
    [".", ",", "1.50.0", Number.NaN],
    ["\u202F", ",", "1\u202F500,5", 1500.5],
    ["\u202F", ",", "1 500", 1500],
    ["\u00A0", ",", "12 34", Number.NaN],
    ["\u2019", ".", "1'500", 1500],
    [",", ".", "12,34,567", 1_234_567],
  ])(
    "reads with %j between thousands and %j before a fraction %j as %d",
    (group, decimal, text, n) => {
      expect(numberIn(text, { group, decimal })).toBe(n);
    },
  );
});

describe("readAmount", () => {
  it.each<[string, AmountOf, string, number]>([
    ["8", "bytes", "GB", 8e9],
    ["8 GB", "bytes", "MB", 8e9],
    ["8gb", "bytes", "MB", 8e9],
    ["8 GiB", "bytes", "GB", 8 * 1024 ** 3],
    ["1.5", "bytes", "GB", 1.5e9],
    ["1,5", "bytes", "GB", 1.5e9],
    ["1,500 MB", "bytes", "GB", 1.5e9],
    ["1,500.5 kB", "bytes", "GB", 1_500_500],
    ["0", "bytes", "GB", 0],
    ["512 B", "bytes", "GB", 512],
    ["30 min", "ms", "h", 1_800_000],
    ["1 h 30 min", "ms", "min", 5_400_000],
    ["1h30m", "ms", "min", 5_400_000],
    ["1.5 hours", "ms", "min", 5_400_000],
    [" 2 days ", "ms", "min", 172_800_000],
    ["1.5", "milli", "", 1500],
    ["250m", "milli", "", 250],
    ["0.1", "milli", "", 100],
  ])("reads %j of %s beside %j as %i", (text, of, unit, n) => {
    expect(readAmount(text, of, unit)).toBe(n);
  });

  it.each<[string, AmountOf, string]>([
    ["", "bytes", "GB"],
    ["much", "bytes", "GB"],
    ["8 G", "bytes", "GB"],
    ["8 GB more", "bytes", "GB"],
    ["about 8 GB", "bytes", "GB"],
    ["-8 GB", "bytes", "GB"],
    ["1.2.3", "bytes", "GB"],
    [".", "bytes", "GB"],
    ["1e3", "bytes", "GB"],
    ["30 min 1 h", "ms", "min"],
    ["1 h 1 h", "ms", "min"],
    ["0.5 B", "bytes", "GB"],
    ["9999999999 TB", "bytes", "GB"],
    ["8 GB", "ms", "min"],
  ])("finds no amount in %j of %s", (text, of, unit) => {
    expect(readAmount(text, of, unit)).toBeUndefined();
  });
});

describe("writeAmount", () => {
  it.each<[number, AmountOf, string, string]>([
    [8e9, "bytes", "GB", "8"],
    [1.5e9, "bytes", "GB", "1.5"],
    [1_500_000_001, "bytes", "GB", "1500000001 B"],
    [256 * 1024 ** 2, "bytes", "GiB", "0.25"],
    [300 * 1024 ** 2, "bytes", "GiB", "300 MiB"],
    [0, "ms", "min", "0"],
    [90_000, "ms", "min", "1.5"],
    [100_000, "ms", "min", "100 s"],
    [1500, "milli", "", "1.5"],
  ])("writes %i of %s beside %s as %j", (n, of, unit, text) => {
    expect(writeAmount(n, of, unit)).toBe(text);
  });

  it("writes what reads as the same number again", () => {
    fc.assert(
      fc.property(
        fc.constantFrom<[AmountOf, string]>(
          ["bytes", "GB"],
          ["bytes", "GiB"],
          ["bytes", "B"],
          ["ms", "h"],
          ["ms", "ms"],
          ["milli", ""],
        ),
        fc.nat({ max: Number.MAX_SAFE_INTEGER }),
        fc.nat({ max: 6 }),
        ([of, unit], n, zeros) => {
          const amount = Math.floor(n / 10 ** zeros) * 10 ** zeros;
          expect(readAmount(writeAmount(amount, of, unit), of, unit)).toBe(amount);
        },
      ),
      { numRuns: 2000 },
    );
  });
});
