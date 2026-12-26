"use client";
import { useEffect, useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import {
  SearchDialog,
  SearchDialogContent,
  SearchDialogFooter,
  SearchDialogOverlay,
  SearchDialogHeader,
  SearchDialogIcon,
  SearchDialogInput,
  SearchDialogList,
  SearchDialogClose,
} from "fumadocs-ui/components/dialog/search";
import type { SharedProps } from "fumadocs-ui/contexts/search";
import { rank, type Section } from "@/lib/search";
import { sectionOf, sections } from "@/lib/sections";
import { basePath } from "@/lib/site.mjs";

export default function Search(props: SharedProps) {
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState<Section[]>();
  const [error, setError] = useState<Error>();
  useEffect(() => {
    if (!props.open || index) return;
    const request = new AbortController();
    setError(undefined);
    fetch(basePath + "/search.json", { signal: request.signal })
      .then((response) => {
        if (!response.ok) throw Error("Unable to load the search index.");
        return response.json();
      })
      .then(setIndex)
      .catch((reason) => {
        if (!request.signal.aborted) setError(reason);
      });
    return () => request.abort();
  }, [props.open, index]);
  // Results come from the section being read, never from another one.
  const scope = sectionOf(usePathname() ?? "/");
  const items = useMemo(() => {
    if (!index || !query.trim()) return null;
    const own = index.filter((entry) => entry.section === scope);
    return rank(own, query).map(({ entry, snippet }) => {
      return {
        type: "page" as const,
        id: entry.url,
        url: entry.url,
        breadcrumbs: [...entry.trail, ...(entry.heading ? [entry.title] : [])],
        content: (
          <>
            <span>{entry.heading || entry.title}</span>
            {snippet && <span className="search-snippet">{snippet}</span>}
          </>
        ),
      };
    });
  }, [index, query, scope]);
  return (
    <SearchDialog
      {...props}
      search={query}
      onSearchChange={setQuery}
      onSelect={() => setQuery("")}
      isLoading={!index && !error}
      error={error}
    >
      <SearchDialogOverlay />
      <SearchDialogContent>
        <SearchDialogHeader>
          <SearchDialogIcon />
          <SearchDialogInput />
          <SearchDialogClose />
        </SearchDialogHeader>
        <SearchDialogList items={items} />
        <SearchDialogFooter className="text-xs text-fd-muted-foreground">
          Searching {sections[scope].scope}
        </SearchDialogFooter>
      </SearchDialogContent>
    </SearchDialog>
  );
}
