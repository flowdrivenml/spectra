"use client";
import { useState } from "react";
import {
  breakEven,
  cpuTime,
  gpuTime,
  machine,
  type GpuInput,
} from "@/lib/benchmark/systems";
import { short, Slider } from "./controls";

const presets: [string, Partial<Logs>][] = [
  ["Parameter combinations", { ops: 9, bytesIn: 0, bytesOut: 3, chains: 60 }],
  ["Numerical batch", { ops: 10, bytesIn: 6, bytesOut: 3, chains: 60 }],
  ["Feature family", { ops: 8, bytesIn: 6, bytesOut: 6, chains: 40 }],
  ["Many instruments", { ops: 8, bytesIn: 6, bytesOut: 6, chains: 20 }],
  ["One order book", { ops: 6, bytesIn: 5, bytesOut: 5, chains: 0 }],
];
// Slider positions: ops and bytes are 2^v, chains 10^(v/10).
type Logs = { ops: number; bytesIn: number; bytesOut: number; chains: number };
const W = 640,
  H = 260,
  left = 60,
  bottom = 34;
const sizes = Array.from({ length: 61 }, (_, i) => 10 ** (3 + i / 10));

function time(s: number) {
  if (s >= 1) return Number(s.toPrecision(3)) + " s";
  if (s >= 1e-3) return Number((s * 1e3).toPrecision(3)) + " ms";
  return Number((s * 1e6).toPrecision(3)) + " µs";
}

export function GpuBreakEven() {
  const [logs, setLogs] = useState<Logs>({
    ops: 7,
    bytesIn: 4,
    bytesOut: 3,
    chains: 60,
  });
  const [size, setSize] = useState(60); // 10^(v/10)
  const [cores, setCores] = useState(8);
  const [resident, setResident] = useState(false);
  const [overlap, setOverlap] = useState(false);
  const input: GpuInput = {
    ops: 2 ** logs.ops,
    bytesIn: 2 ** logs.bytesIn,
    bytesOut: 2 ** logs.bytesOut,
    chains: Math.round(10 ** (logs.chains / 10)),
    cores,
    resident,
    overlap,
  };
  const set = (key: keyof Logs) => (v: number) =>
    setLogs({ ...logs, [key]: v });
  const n = 10 ** (size / 10);
  const cpu = cpuTime(n, input);
  const gpu = gpuTime(n, input);
  const even = breakEven(input);
  const series = [
    {
      name: "CPU",
      color: "cyan",
      dash: "",
      at: (m: number) => cpuTime(m, input).total,
    },
    {
      name: "GPU",
      color: "gold",
      dash: "7 3",
      at: (m: number) => gpuTime(m, input).total,
    },
  ];
  const all = series.flatMap((s) => sizes.map(s.at));
  const lo = Math.floor(Math.log10(Math.min(...all)));
  const hi = Math.ceil(Math.log10(Math.max(...all)));
  const x = (m: number) => left + ((Math.log10(m) - 3) / 6) * (W - left - 12);
  const y = (s: number) =>
    H - bottom - ((Math.log10(s) - lo) / (hi - lo)) * (H - bottom - 12);
  const deviceBytes = n * (input.bytesIn + input.bytesOut);
  return (
    <figure className="demo not-prose sys" aria-label="CPU and GPU break-even">
      <figcaption>
        <strong>Where an accelerator would start to pay off</strong>
        <span className="illustrative">
          Illustrative constants · not measured
        </span>
      </figcaption>
      <div className="body">
        <div className="controls">
          {presets.map(([label, values]) => (
            <button
              type="button"
              key={label}
              onClick={() => setLogs({ ...logs, ...values })}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="controls">
          <Slider
            label="Operations per item"
            value={logs.ops}
            show={short(input.ops)}
            min={1}
            max={16}
            onChange={set("ops")}
          />
          <Slider
            label="Input bytes per item"
            value={logs.bytesIn}
            show={short(input.bytesIn)}
            min={0}
            max={10}
            onChange={set("bytesIn")}
          />
          <Slider
            label="Output bytes per item"
            value={logs.bytesOut}
            show={short(input.bytesOut)}
            min={0}
            max={10}
            onChange={set("bytesOut")}
          />
          <Slider
            label="Independent chains"
            value={logs.chains}
            show={short(input.chains)}
            min={0}
            max={60}
            onChange={set("chains")}
          />
          <Slider
            label="CPU cores"
            value={cores}
            show={String(cores)}
            min={1}
            max={64}
            onChange={setCores}
          />
          <Slider
            label="Workload items"
            value={size}
            show={short(n)}
            min={30}
            max={90}
            onChange={setSize}
          />
          <label className="inline">
            <input
              type="checkbox"
              checked={resident}
              onChange={(e) => setResident(e.target.checked)}
            />
            Input already on the device
          </label>
          <label className="inline">
            <input
              type="checkbox"
              checked={overlap}
              onChange={(e) => setOverlap(e.target.checked)}
            />
            Transfers overlap the kernel
          </label>
        </div>
        <p role="status" data-testid="break-even">
          {even === null
            ? "No break-even: the GPU is slower at every size."
            : `Break-even at about ${short(even)} items.`}
        </p>
        <div className="scroll" tabIndex={0}>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            role="img"
            aria-label="CPU and GPU time against workload size, logarithmic axes"
          >
            {Array.from({ length: hi - lo + 1 }, (_, i) => 10 ** (lo + i)).map(
              (s) => (
                <g key={s}>
                  <line
                    x1={left}
                    x2={W - 12}
                    y1={y(s)}
                    y2={y(s)}
                    stroke="var(--line)"
                  />
                  <text x={left - 6} y={y(s) + 4} textAnchor="end">
                    {time(s)}
                  </text>
                </g>
              ),
            )}
            {[1e3, 1e5, 1e7, 1e9].map((m) => (
              <text
                key={m}
                x={x(m)}
                y={H - bottom + 14}
                textAnchor={m === 1e9 ? "end" : "middle"}
              >
                {short(m)}
              </text>
            ))}
            <text x={(W + left) / 2} y={H - 4} textAnchor="middle">
              items
            </text>
            {series.map((s) => (
              <polyline
                key={s.name}
                fill="none"
                stroke={`var(--${s.color})`}
                strokeWidth={2}
                strokeDasharray={s.dash}
                points={sizes.map((m) => `${x(m)},${y(s.at(m))}`).join(" ")}
              >
                <title>{s.name}</title>
              </polyline>
            ))}
            <line
              x1={x(n)}
              x2={x(n)}
              y1={8}
              y2={H - bottom}
              stroke="var(--quiet)"
              strokeDasharray="2 2"
            />
            {even !== null && even >= 1e3 && even <= 1e9 && (
              <circle
                cx={x(even)}
                cy={y(cpuTime(even, input).total)}
                r={5}
                fill="var(--mint)"
              >
                <title>{`Break-even: ${short(even)} items`}</title>
              </circle>
            )}
          </svg>
        </div>
        <ul className="sys-legend">
          <li>
            <span style={{ borderTop: "3px solid var(--cyan)" }} />
            CPU
          </li>
          <li>
            <span style={{ borderTop: "3px dashed var(--gold)" }} />
            GPU
          </li>
        </ul>
        <div className="scroll" tabIndex={0}>
          <table>
            <thead>
              <tr>
                <th>At {short(n)} items</th>
                <th>Transfer in</th>
                <th>Compute or kernel</th>
                <th>Transfer out / host memory</th>
                <th>Overhead</th>
                <th>Total</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>CPU</td>
                <td>none</td>
                <td>{time(cpu.compute)}</td>
                <td>{time(cpu.memory)}</td>
                <td>{time(cpu.overhead)}</td>
                <td data-testid="cpu-total">{time(cpu.total)}</td>
              </tr>
              <tr>
                <td>GPU</td>
                <td>{time(gpu.transferIn)}</td>
                <td>{time(gpu.kernel)}</td>
                <td>{time(gpu.transferOut)}</td>
                <td>{time(gpu.overhead)}</td>
                <td data-testid="gpu-total">{time(gpu.total)}</td>
              </tr>
            </tbody>
          </table>
        </div>
        {deviceBytes > machine.deviceBytes && (
          <p>
            Input and output exceed the assumed 16 GB of device memory: the work
            must be tiled, which adds launches this model omits.
          </p>
        )}
        <p className="takeaway">
          Assumed: {short(machine.coreRate)} operations per second per core,{" "}
          {short(machine.hostBandwidth)}B/s host memory, {short(machine.link)}
          B/s link, {short(machine.gpuRate)} operations per second on a device
          with {machine.gpuLanes} lanes, {time(machine.gpuOverhead)} of setup
          and launch. Changing them moves the break-even; only measurement on
          the target machine locates it.
        </p>
      </div>
    </figure>
  );
}
