import type { Metadata } from "next";
import { site } from "./site.mjs";

export function sharing(
  title: string,
  description: string,
  slug = "",
): Metadata {
  const url = site + (slug ? slug + "/" : "");
  const label = slug ? title + " · Spectra" : title;
  return {
    title: { absolute: label },
    description,
    alternates: { canonical: url },
    openGraph: {
      type: "website",
      siteName: "Spectra",
      url,
      title: label,
      description,
    },
  };
}
