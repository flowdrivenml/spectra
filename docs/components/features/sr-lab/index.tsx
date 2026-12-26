"use client";
// Support and resistance laboratories: separate chunks, fetched where shown.
import dynamic from "next/dynamic";

const loading = () => <p className="feat-loading">Loading laboratory…</p>;

const Laboratory = dynamic(() => import("./laboratory"), { loading });
const Horizons = dynamic(() => import("./horizons"), { loading });
const Transitions = dynamic(() => import("./transitions"), { loading });

export function SupportResistanceLab() {
  return <Laboratory />;
}
export function HorizonLab() {
  return <Horizons />;
}
export function ZoneStateMachine() {
  return <Transitions />;
}
