import { expect, test } from "@playwright/test";
import { budget, bookBytes, scan } from "../lib/performance-data";

const read = new Set(["price", "quantity"]);

test("a two-field scan loads fewer lines when the fields are columns", () => {
  // 1024 records of 40 bytes is 640 lines of 64 bytes.
  expect(scan("aos", read)).toMatchObject({ lines: 640, useful: 16384 });
  // Two 8-byte columns: 128 lines each, all useful.
  expect(scan("soa", read)).toMatchObject({ lines: 256, utilization: 1 });
  const blocked = scan("aosoa", read);
  expect(blocked.useful).toBe(16384);
  expect(blocked.lines).toBeGreaterThan(256);
  expect(blocked.lines).toBeLessThan(640);
});

test("reading nothing loads nothing", () => {
  expect(scan("aos", new Set())).toMatchObject({ lines: 0, utilization: 0 });
});

test("the memory budget adds its parts and scales with instruments", () => {
  expect(bookBytes("dense", 1000)).toBe(32_000);
  expect(bookBytes("tree", 7)).toBe(320);
  const input = {
    instruments: 1,
    book: "fixed" as const,
    levels: 10,
    features: 1,
    parameters: 0,
    window: 0,
    workers: 1,
    batch: 1,
    outstanding: 1,
    outputRow: 64,
  };
  const one = budget(input);
  expect(one.total).toBe(320 + 160 + 40 + 64 + (1 << 20));
  expect(budget({ ...input, instruments: 2 }).parts.books).toBe(640);
});
