"use client";
import { useEffect, useState } from "react";
import { basePath } from "@/lib/site.mjs";

/**
 * The animated emblem. It starts still for visitors who prefer reduced motion
 * and can always be paused.
 */
export function Emblem() {
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    setPlaying(!matchMedia("(prefers-reduced-motion: reduce)").matches);
  }, []);
  return (
    <div className="emblem">
      <img
        src={basePath + "/assets/brand/emblem." + (playing ? "webp" : "png")}
        width={520}
        height={480}
        alt="A serpent coiled around a candlestick inside a triangle, beneath a watching eye"
      />
      <button type="button" onClick={() => setPlaying(!playing)}>
        {playing ? "Pause animation" : "Play animation"}
      </button>
    </div>
  );
}
