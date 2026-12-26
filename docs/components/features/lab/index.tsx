"use client";
// The three laboratories are a separate chunk, fetched only where shown.
import dynamic from "next/dynamic";

const loading = () => <p className="feat-loading">Loading laboratory…</p>;

const Composition = dynamic(() => import("./composition"), { loading });
const Impact = dynamic(() => import("./impact"), { loading });
const History = dynamic(() => import("./history"), { loading });

export function CompositionLab() {
  return <Composition />;
}
export function ImpactLab() {
  return <Impact />;
}
export function HistoryLab() {
  return <History />;
}
