import { existsSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { benchComponents, domains } from "../data/benchmark/components";
import {
  assemble,
  reference,
  slotIds,
  slots,
  type Conditions,
} from "../lib/benchmark/assembly";

const strict: Conditions = {
  unbounded: true,
  instruments: false,
  exact: true,
};

test("the reference variant is admissible and changes nothing", () => {
  const result = assemble(reference, strict);
  expect(result.valid).toBe(true);
  expect(result.issues).toEqual([]);
  expect(result.rerun).toEqual([]);
  expect(result.stages.some((s) => s.changed)).toBe(false);
});

test("compatibility constraints reject unfaithful variants", () => {
  const dense = { ...reference, book: "dense" };
  expect(assemble(dense, strict).valid).toBe(false);
  expect(assemble(dense, { ...strict, unbounded: false }).valid).toBe(true);
  const gpu = { ...reference, backend: "gpu" };
  expect(assemble(gpu, strict).valid).toBe(false);
  expect(assemble(gpu, { ...strict, exact: false }).valid).toBe(true);
});

test("rows feeding vector kernels need a measured adapter", () => {
  const stages = (layout: string) =>
    assemble({ ...reference, layout, backend: "simd" }, strict).stages.map(
      (s) => s.id,
    );
  expect(stages("aos")).toContain("adapter");
  expect(stages("soa")).not.toContain("adapter");
});

test("every combination evaluates", () => {
  let variants = [reference];
  for (const id of slotIds)
    variants = variants.flatMap((v) =>
      slots[id].options.map((o) => ({ ...v, [id]: o.id })),
    );
  expect(variants).toHaveLength(5 * 3 * 5 * 3);
  for (const v of variants)
    expect(assemble(v, strict).stages.length).toBeGreaterThanOrEqual(5);
});

test("the matrix covers every domain with honest entries", () => {
  for (const domain of Object.keys(domains))
    expect(
      benchComponents.some((c) => c.domain === domain),
      domain,
    ).toBe(true);
  const names = benchComponents.map((c) => c.domain + c.name);
  expect(new Set(names).size).toBe(names.length);
  for (const c of benchComponents) {
    if (c.status === "existing")
      expect(c.sources?.length, c.name).toBeGreaterThan(0);
    if (c.page)
      expect(
        ["", "/index"].some((end) => existsSync(`content/${c.page}${end}.mdx`)),
        c.page,
      ).toBe(true);
  }
});
