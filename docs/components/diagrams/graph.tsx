"use client";
import { useMemo } from "react";
import type { GraphSpec } from "@/data/graphs";
import { SpectraDiagram } from "./spectra";

export function Graph({
  spec,
  inactive,
}: {
  spec: GraphSpec;
  inactive?: Set<string>;
}) {
  const nodes = useMemo(() => spec.nodes, [spec]);
  return (
    <SpectraDiagram
      title={spec.title}
      caption={spec.caption}
      nodes={nodes}
      edges={spec.edges}
      inactive={inactive}
    />
  );
}
