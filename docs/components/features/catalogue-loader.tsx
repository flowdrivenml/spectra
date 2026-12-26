"use client";
import dynamic from "next/dynamic";
import type { Entry } from "@/lib/features/catalogue";

const Catalogue = dynamic(() => import("./catalogue"), {
  loading: () => <p className="feat-loading">Loading catalogue…</p>,
});

export function CatalogueLoader(props: {
  entries: Entry[];
  pages: Record<string, string>;
}) {
  return <Catalogue {...props} />;
}
