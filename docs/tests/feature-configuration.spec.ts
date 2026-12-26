import { expect, test } from "@playwright/test";
import { readFileSync, readdirSync } from "node:fs";
import schema from "../data/configuration/schema.json" with { type: "json" };
import {
  fieldFor,
  fields,
  parseToml,
  resolve,
  rules,
  type Source,
} from "../lib/configuration";

const root = "data/configuration/";
const text = (path: string) => readFileSync(path, "utf8");
const example = (name: string, extra: Record<string, string> = {}) => ({
  read: (path: string) =>
    extra[path] ?? text(`${root}examples/${name}/${path}`),
});
const run = (name: string, options: Partial<Source> = {}) =>
  resolve({ ...example(name), ...options });

/** Minimal example with extra tables appended or keys overridden. */
const minimal = (...overrides: string[]) => run("minimal", { overrides });

test("the schema is complete and self-consistent", () => {
  const ids = fields.map((f) => f.id);
  expect(new Set(ids).size).toBe(ids.length);
  for (const f of fields) {
    for (const key of ["label", "type", "description", "effect", "doc"])
      expect(f[key as keyof typeof f], `${f.id} ${key}`).toBeTruthy();
    expect(Object.keys(schema.change_classes)).toContain(f.change);
    expect(schema.sections.map((s) => s.id).concat("schema_version")).toContain(
      f.id.split(".")[0],
    );
    if (f.default !== undefined && f.values) {
      for (const v of [f.default].flat()) expect(f.values).toContain(v);
    }
    expect(f.optimizable).toBe(f.search !== undefined);
    expect(text(`content/${f.doc}.mdx`)).toContain("# ");
  }
  const referenced = JSON.stringify([
    rules,
    fields.map((f) => f.available_when),
  ]);
  for (const [, id] of referenced.matchAll(/"field":"([^"]+)"/g))
    expect(ids).toContain(id);
});

test("the minimal example is valid and takes defaults", () => {
  const { errors, effective, explicit } = minimal();
  expect(errors).toEqual([]);
  expect(effective.get("representation.price")).toMatchObject({
    value: "decimal",
    layer: "default",
  });
  expect(explicit.has("representation.price")).toBe(false);
  // Without depth there is no book to configure.
  expect(effective.has("order_book.implementation")).toBe(false);
});

test("the advanced example is valid and precedence is as documented", () => {
  const { errors, effective } = run("advanced");
  expect(errors).toEqual([]);
  const from = (key: string) => {
    const o = effective.get(key)!;
    return [o.value, o.layer];
  };
  expect(from("execution.workers")).toEqual([12, "project"]);
  expect(from("execution.scheduler")).toEqual(["cost_aware", "profile"]);
  // Pipeline beats profile, and stays explicit although it equals the default.
  expect(from("execution.resources.batch_size")).toEqual([16384, "pipeline"]);
  expect(from("execution.resources.queue_capacity")).toEqual([8, "default"]);

  const overridden = run("advanced", { overrides: ["execution.workers=4"] });
  expect(overridden.errors).toEqual([]);
  expect(overridden.effective.get("execution.workers")).toMatchObject({
    value: 4,
    layer: "override",
  });
});

test("the benchmark and optimization pipelines are valid", () => {
  for (const file of ["benchmarks/orderbook", "optimization/throughput"])
    expect(run("advanced", { pipeline: `config/${file}.toml` }).errors).toEqual(
      [],
    );
});

test("invalid combinations are rejected with a reason", () => {
  const cases: [string, string[], string][] = [
    ["minimal", ["execution.workerz=2"], "unknown field"],
    ["minimal", ["execution.workers=2.0"], "expected integer"],
    ["minimal", ["execution.workers=2"], "sequential_one_worker"],
    [
      "minimal",
      ['representation.price="fixed_point"'],
      "price_scale: required",
    ],
    [
      "minimal",
      ['representation.price="fixed_point"', "representation.price_scale=0"],
      "cannot represent instrument.tick_size",
    ],
    ["minimal", ['features.delta.half_life="1s"'], "does not apply"],
    ["minimal", ['features.delta.sampling="absent"'], "no sampling table"],
    [
      "minimal",
      ['features.x.kind="order_flow_imbalance"'],
      "needs input.depth",
    ],
    ["minimal", ['instrument.tick_size="0"'], "greater than 0"],
    [
      "minimal",
      ['optimization.objective="throughput"'],
      "parameters: required",
    ],
    ["advanced", ['representation.price="decimal"'], "dense_book_needs_ticks"],
    ["advanced", ['representation.metadata="minimal"'], "needs sequence"],
    [
      "advanced",
      ['sampling.dollar.kind="time"'],
      "sampling.dollar.threshold: does not apply",
    ],
  ];
  for (const [name, overrides, message] of cases)
    expect(
      run(name, { overrides }).errors.join("\n"),
      overrides.join(),
    ).toContain(message);
});

test("a layer rejects duplicates, cycles and misplaced keys", () => {
  const project = text(root + "examples/minimal/spectra.toml");
  const errors = (files: Record<string, string>, options = {}) =>
    resolve({ ...example("minimal", files), ...options }).errors.join("\n");
  const head = 'schema_version = 1\ninclude = ["a.toml"]\n';
  const body = project.replace("schema_version = 1\n", head);
  expect(
    errors({
      "spectra.toml": body,
      "a.toml": 'schema_version = 1\n[project]\nname = "other"',
    }),
  ).toContain("set by both");
  expect(
    errors({
      "spectra.toml": body,
      "a.toml": 'schema_version = 1\ninclude = ["spectra.toml"]',
    }),
  ).toContain("include cycle");
  expect(
    errors(
      { "p.toml": 'schema_version = 1\n[input]\ntrades = "x"' },
      { profile: "p.toml" },
    ),
  ).toContain("a profile cannot set this");
  expect(
    errors({ "p.toml": "[execution]\nworkers = 1" }, { profile: "p.toml" }),
  ).toContain("schema_version must be 1");
});

test("every TOML block on the configuration pages is checked", () => {
  let blocks = 0;
  for (const page of readdirSync("content/configuration")) {
    const source = text("content/configuration/" + page);
    for (const [, block] of source.matchAll(/^```toml\n([\s\S]*?)^```$/gm)) {
      blocks++;
      const tag = block.split("\n")[0];
      const where = `${page}: ${tag}`;
      const document = parseToml(block);
      if (tag.startsWith("# file: ")) {
        const file = root + tag.slice(8);
        expect(block, where).toBe(text(file));
      } else if (tag.startsWith("# implemented: ")) {
        expect(block.slice(tag.length + 1), where).toBe(
          text("../" + tag.slice(15)),
        );
      } else if (tag.startsWith("# invalid: ")) {
        const result = minimal(...block.split("\n").slice(1).filter(Boolean));
        expect(result.errors.join("\n"), where).toContain(tag.slice(11));
      } else {
        // A fragment: every key must exist and have an accepted value.
        expect(tag, where).toBe("# fragment");
        const keys: string[] = [];
        const walk = (table: object, prefix: string) => {
          for (const [k, v] of Object.entries(table))
            if (v?.constructor === Object || Object.getPrototypeOf(v) === null)
              walk(v as object, prefix + k + ".");
            else keys.push(prefix + k);
        };
        walk(document, "");
        for (const key of keys)
          if (!Object.hasOwn(schema.loader_keys, key))
            expect(fieldFor(key), `${where} ${key}`).toBeTruthy();
        const result = resolve({
          read: () =>
            block.includes("schema_version")
              ? block
              : "schema_version = 1\n" + block,
        });
        // Missing context is expected in a fragment; bad values are not.
        expect(
          result.errors.filter((e) => /: (expected|must)/.test(e)),
          where,
        ).toEqual([]);
      }
    }
  }
  expect(blocks).toBeGreaterThan(15);
});

test("the complete examples page shows every example file", () => {
  const page = text("content/configuration/examples.mdx");
  const files = readdirSync(root + "examples", {
    recursive: true,
    encoding: "utf8",
  }).filter((f) => f.endsWith(".toml"));
  for (const file of files)
    expect(page).toContain(`# file: examples/${file}\n`);
});
