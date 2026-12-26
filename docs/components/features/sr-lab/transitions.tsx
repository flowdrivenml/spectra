"use client";
import { useMemo, useState } from "react";
import {
  penetration,
  runZone,
  type Phase,
  type ZoneConfig,
} from "@/lib/features/sr-transitions";
import {
  SpectraDiagram,
  type DiagramEdge,
} from "@/components/diagrams/spectra";
import { Choice, Slider } from "../lab/shared";
import { Playback, usePlayback } from "./playback";

const paths = {
  rejection: {
    name: "Touch and rejection",
    prices: [108, 105, 103, 101, 100, 101, 103, 105, 107],
  },
  false: {
    name: "False breakout",
    prices: [106, 103, 101, 99, 97, 100, 102, 104, 106],
  },
  retest: {
    name: "Breakout and retest",
    prices: [105, 102, 100, 97, 96, 95, 96, 98, 100, 98, 95, 93],
  },
  repeated: {
    name: "Repeated tests, deeper each time",
    prices: [105, 101, 104, 100, 104, 99, 103, 97, 96, 95, 94],
  },
} as const;
type PathId = keyof typeof paths;

const nodes: Record<Phase, [number, number, string]> = {
  away: [70, 40, "Away"],
  approach: [230, 40, "Approach"],
  touch: [390, 40, "Touch"],
  inside: [550, 40, "Inside"],
  beyond: [550, 150, "Beyond (unconfirmed)"],
  expired: [230, 150, "Expired"],
};
/** from, to, label, bend. */
const edges: [Phase, Phase, string, number][] = [
  ["away", "approach", "u ≥ −a", -16],
  ["approach", "away", "u < −(a+h)", -16],
  ["approach", "touch", "u ≥ −ε", 0],
  ["touch", "inside", "u ≥ 0", 0],
  ["inside", "beyond", "u > W+β", -22],
  ["beyond", "inside", "u ≤ W+β (false)", -22],
  ["inside", "approach", "u ≤ −δ (rejection)", 58],
  ["beyond", "approach", "dwell: confirmed, role flips", 16],
  ["inside", "expired", "timeout", 0],
  ["expired", "away", "u < −a", 0],
];

const machine = {
  nodes: Object.fromEntries(
    Object.entries(nodes).map(([key, [, , label]]) => [key, { label }]),
  ),
  edges: edges.map(([from, to, label]): DiagramEdge => [from, to, label]),
};

export default function Transitions() {
  const [which, setWhich] = useState<PathId>("retest");
  const [reject, setReject] = useState(3);
  const [margin, setMargin] = useState(1);
  const [dwell, setDwell] = useState(2);
  const [timeout, setLimit] = useState(20);
  const prices = paths[which].prices;
  const config: ZoneConfig = useMemo(
    () => ({
      lower: 99,
      upper: 101,
      side: 1,
      approach: 3,
      hysteresis: 1,
      touch: 0,
      reject,
      margin,
      dwell,
      timeout,
    }),
    [reject, margin, dwell, timeout],
  );
  const play = usePlayback(prices.length - 1, 0);
  const steps = useMemo(
    () => runZone(prices.slice(0, play.t + 1), config),
    [prices, play.t, config],
  );
  const now = steps[steps.length - 1];
  const x = (i: number) => 40 + (i / (prices.length - 1)) * 580;
  const y = (p: number) => 10 + (110 - p) * 7;
  return (
    <figure
      className="lab feat flab srl not-prose"
      aria-label="Zone interaction state machine"
    >
      <figcaption>
        <strong>Zone interaction state machine</strong>
        <span className="illustrative">Illustrative paths</span>
      </figcaption>
      <div className="lab-controls">
        <Choice
          label="Price path"
          value={which}
          options={
            Object.entries(paths).map(([k, v]) => [k, v.name]) as [
              PathId,
              string,
            ][]
          }
          onChange={(v) => {
            setWhich(v);
            play.reset();
          }}
        />
        <Slider
          label="Rejection distance δ"
          value={reject}
          min={1}
          max={8}
          onChange={setReject}
        />
        <Slider
          label="Break margin β"
          value={margin}
          min={0}
          max={5}
          onChange={setMargin}
        />
        <Slider
          label="Dwell to accept (observations)"
          value={dwell}
          min={1}
          max={5}
          onChange={setDwell}
        />
        <Slider
          label="Timeout (observations)"
          value={timeout}
          min={2}
          max={20}
          onChange={setLimit}
        />
      </div>
      <Playback play={play} last={prices.length - 1} unit="Observation" />
      <SpectraDiagram
        title={`Zone state, currently ${now.state.side === 1 ? "support" : "resistance"}`}
        nodes={machine.nodes}
        edges={machine.edges}
        selected={now.state.phase}
      />
      <p className="feat-value" aria-live="polite">
        State <output>{nodes[now.state.phase][2]}</output>{" "}
        <span>
          role {now.state.side === 1 ? "support" : "resistance"}, completed
          tests {now.state.tests}, penetration u ={" "}
          {penetration(prices[play.t], config, now.state.side)}, W = 2
        </span>
      </p>
      <div className="table-scroll" tabIndex={0}>
        <table>
          <caption>Events, stamped when they became knowable</caption>
          <thead>
            <tr>
              <th>Observation</th>
              <th>Price</th>
              <th>Events</th>
            </tr>
          </thead>
          <tbody>
            {steps.flatMap((s, i) =>
              s.events.length ? (
                <tr key={i}>
                  <td>{i}</td>
                  <td>{prices[i]}</td>
                  <td>{s.events.join(", ")}</td>
                </tr>
              ) : (
                []
              ),
            )}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
