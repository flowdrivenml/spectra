"use client";
import { useState } from "react";
import {
  mid,
  venueIds,
  venueNames,
  type VenueId,
} from "@/lib/features/multistream";
import {
  alignTimeline,
  type TimelineSettings,
} from "@/lib/features/multistream-timeline";

const END = 1150;
const W = 640;
const x = (t: number) => 70 + (t / END) * (W - 80);
const lane = (v: VenueId) => 30 + venueIds.indexOf(v) * 46;

export function AlignmentTimeline() {
  const [s, set] = useState<TimelineSettings>({
    domain: "exchange",
    now: 310,
    extraDelay: 0,
    ties: "rank",
    first: "binance",
  });
  const update = (patch: Partial<TimelineSettings>) => set({ ...s, ...patch });
  const r = alignTimeline(s);
  return (
    <figure className="lab not-prose" aria-label="Alignment timeline">
      <figcaption>
        <strong>Which observations exist at time t?</strong>
        <span className="illustrative">Invented events on three venues</span>
      </figcaption>
      <div className="lab-controls">
        <label>
          Order and cut by
          <select
            value={s.domain}
            onChange={(e) =>
              update({ domain: e.target.value as TimelineSettings["domain"] })
            }
          >
            <option value="exchange">Exchange time</option>
            <option value="receipt">Receipt time</option>
          </select>
        </label>
        <label>
          Equal timestamps
          <select
            value={s.ties}
            onChange={(e) =>
              update({ ties: e.target.value as TimelineSettings["ties"] })
            }
          >
            <option value="rank">One event at a time</option>
            <option value="batch">Whole instant at once</option>
          </select>
        </label>
        <label>
          Venue ranked first
          <select
            value={s.first}
            onChange={(e) => update({ first: e.target.value as VenueId })}
          >
            {venueIds.map((v) => (
              <option key={v} value={v}>
                {venueNames[v]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Extra Binance delay: {s.extraDelay} ms
          <input
            type="range"
            aria-label="Extra Binance delay"
            min={0}
            max={200}
            step={10}
            value={s.extraDelay}
            onChange={(e) => update({ extraDelay: Number(e.target.value) })}
          />
        </label>
        <label className="lab-scrub">
          Decision time t: {s.now} ms
          <input
            type="range"
            aria-label="Decision time"
            min={0}
            max={END}
            step={5}
            value={s.now}
            onChange={(e) => update({ now: Number(e.target.value) })}
          />
        </label>
      </div>
      <svg
        viewBox={`0 0 ${W} 150`}
        role="img"
        aria-label="Exchange and receipt time of every message, per venue"
      >
        {venueIds.map((v) => (
          <g key={v}>
            <text x={6} y={lane(v) + 4}>
              {venueNames[v]}
            </text>
            <line
              x1={x(0)}
              x2={x(END)}
              y1={lane(v)}
              y2={lane(v)}
              stroke="var(--line)"
            />
          </g>
        ))}
        {r.events.map((e) => {
          const y = lane(e.venue);
          const used =
            (s.domain === "exchange" ? e.eventTime : e.receiptTime) <= s.now;
          const early = used && e.receiptTime > s.now;
          const color = early ? "var(--coral)" : "var(--mint)";
          return (
            <g key={e.venue + e.seq} opacity={used ? 1 : 0.3}>
              <line
                x1={x(e.eventTime)}
                y1={y - 9}
                x2={x(e.receiptTime)}
                y2={y + 9}
                stroke={color}
              />
              <circle
                cx={x(e.eventTime)}
                cy={y - 9}
                r={3}
                fill="none"
                stroke={color}
              />
              <circle cx={x(e.receiptTime)} cy={y + 9} r={3} fill={color} />
            </g>
          );
        })}
        <line className="cursor" x1={x(s.now)} x2={x(s.now)} y1={8} y2={142} />
      </svg>
      <p>
        Hollow: stamped by the venue. Filled: received. Red: used at t although
        not yet received.
      </p>
      <div className="table-scroll" tabIndex={0}>
        <table>
          <thead>
            <tr>
              <th>Venue</th>
              <th>Mid as of t</th>
              <th>Age (ms)</th>
            </tr>
          </thead>
          <tbody>
            {venueIds.map((v) => (
              <tr key={v}>
                <td>{venueNames[v]}</td>
                <td>{r.held[v] ? mid(r.held[v].quote).toFixed(2) : "none"}</td>
                <td>{r.held[v]?.age ?? "none"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <dl aria-live="polite">
        <dt>Mean mid</dt>
        <dd data-testid="consensus">
          {r.consensus?.toFixed(3) ?? "undefined"}
        </dd>
        <dt>Range of mids (bps)</dt>
        <dd>{r.dispersion?.toFixed(2) ?? "undefined"}</dd>
        <dt>Messages used before receipt</dt>
        <dd data-testid="early">{r.early.length}</dd>
        <dt>First venue to show mid 100.40</dt>
        <dd data-testid="leader">
          {r.leader ? venueNames[r.leader] : "not yet"}
        </dd>
        <dt>Largest Binance to Bybit gap after 300 ms (bps)</dt>
        <dd data-testid="divergence">{r.divergence.toFixed(2)}</dd>
      </dl>
    </figure>
  );
}
