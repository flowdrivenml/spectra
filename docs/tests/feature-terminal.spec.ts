import { expect, test } from "@playwright/test";
import samples from "../data/terminal/samples.json" with { type: "json" };
import small from "../data/terminal/frames-80x24.json" with { type: "json" };
import large from "../data/terminal/frames-100x30.json" with { type: "json" };
import { resolve } from "../lib/configuration";

// The TOML that the terminal prototype writes must agree with the schema.
for (const [name, sample] of Object.entries(samples))
  test(`terminal TOML sample ${name} against the schema`, () => {
    const { errors } = resolve({ read: () => sample.toml });
    if (sample.valid) expect(errors).toEqual([]);
    else
      expect(errors.join("\n")).toContain(
        'representation.price = "integer_ticks"',
      );
  });

test("exported terminal frames are complete and closed", () => {
  for (const data of [small, large]) {
    const widths = data.lines.map((line) =>
      line.reduce((n, [text]) => n + [...String(text)].length, 0),
    );
    expect(new Set(widths)).toEqual(new Set([data.width]));
    const broken = data.nodes.filter(
      (node) =>
        node.rows.length !== data.height ||
        Object.values(node.next).some((to) => !data.nodes[to as number]),
    );
    expect(broken).toEqual([]);
    expect(data.tour.steps).toHaveLength(17);
    expect(data.scenes).toHaveLength(10);
  }
});
