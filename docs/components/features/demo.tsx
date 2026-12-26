"use client";
// The demonstrations are a separate chunk, fetched only by pages that show one.
import dynamic from "next/dynamic";

const Runtime = dynamic(() => import("./demo-runtime"), {
  loading: () => <p className="feat-loading">Loading demonstration…</p>,
});

export function DemoLoader({ id }: { id: string }) {
  return <Runtime key={id} id={id} />;
}
