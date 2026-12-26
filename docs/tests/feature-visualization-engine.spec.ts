import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { resolve } from "../lib/configuration";

const root = "data/configuration/";
const text = (path: string) => readFileSync(path, "utf8");
const run = (...overrides: string[]) =>
  resolve({
    read: (path) =>
      text(
        path === "view.toml"
          ? root + "visualization.toml"
          : root + "examples/minimal/" + path,
      ),
    pipeline: "view.toml",
    overrides,
  });

test("the visualization example is valid", () => {
  const { errors, effective } = run();
  expect(errors).toEqual([]);
  expect(effective.get("visualization.layers.pressure.full_scale")).toBe(
    undefined,
  );
  expect(effective.get("visualization.views.features.clock")?.value).toBe(
    "physical_time",
  );
});

test("invalid visualization settings are rejected", () => {
  const cases: [string, string][] = [
    [
      'visualization.layers.pressure.normalization="full_sample"',
      "causal_replay_normalization",
    ],
    ['visualization.presentation="terminal_cells"', "cells_renderer"],
    ['visualization.backend="cells"', "pixel_renderer"],
    [
      'visualization.views.main.layers=["liquidity", "absent"]',
      "no visualization.layers table named absent",
    ],
    [
      'visualization.layers.raster.features=["absent"]',
      "no features table named absent",
    ],
    [
      'visualization.layers.raster.memory="1m"',
      "visualization.layers.raster.memory: does not apply",
    ],
    [
      'visualization.layers.extra.kind="support_resistance"',
      "source: required",
    ],
    ["visualization.refresh_hz=0", "must be at least 1"],
  ];
  for (const [override, message] of cases)
    expect(run(override).errors.join("\n"), override).toContain(message);
  expect(
    run(
      "visualization.replay.causal=false",
      'visualization.layers.pressure.normalization="full_sample"',
    ).errors,
  ).toEqual([]);
});

test("the configuration page shows the tested file", () => {
  const page = text("content/visualization/engine/configuration.mdx");
  expect(page).toContain(
    "```toml\n" + text(root + "visualization.toml") + "```\n",
  );
});
