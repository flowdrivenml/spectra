"use client";
import { useEffect, useState } from "react";

/** A deterministic cursor over 0..last: play, pause, step both ways, reset. */
export function usePlayback(last: number, initial: number) {
  const [t, setT] = useState(initial);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(5);
  const at = Math.min(t, last);
  useEffect(() => {
    if (!playing || at >= last) return;
    const timer = setTimeout(() => setT(at + 1), 1000 / speed);
    return () => clearTimeout(timer);
  }, [playing, at, last, speed]);
  const move = (next: number) => {
    setPlaying(false);
    setT(Math.max(0, Math.min(last, next)));
  };
  return {
    t: at,
    playing: playing && at < last,
    speed,
    setSpeed,
    move,
    toggle: () => {
      if (!playing && at >= last) setT(0);
      setPlaying(!(playing && at < last));
    },
    reset: () => move(0),
  };
}

export function Playback({
  play,
  last,
  unit,
}: {
  play: ReturnType<typeof usePlayback>;
  last: number;
  unit: string;
}) {
  return (
    <div className="lab-playback">
      <button type="button" onClick={play.toggle}>
        {play.playing ? "Pause" : "Play"}
      </button>
      <button type="button" onClick={() => play.move(play.t - 1)}>
        Step back
      </button>
      <button type="button" onClick={() => play.move(play.t + 1)}>
        Step
      </button>
      <button type="button" onClick={play.reset}>
        Reset
      </button>
      <label>
        Speed
        <select
          value={play.speed}
          onChange={(e) => play.setSpeed(Number(e.target.value))}
        >
          {[1, 2, 5, 10, 20].map((v) => (
            <option key={v} value={v}>
              {v} steps/s
            </option>
          ))}
        </select>
      </label>
      <label className="lab-scrub">
        <span>
          {unit} {play.t} of {last}
        </span>
        <input
          type="range"
          min={0}
          max={last}
          value={play.t}
          onChange={(e) => play.move(Number(e.target.value))}
        />
      </label>
    </div>
  );
}
