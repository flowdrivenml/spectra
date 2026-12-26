import { Children, isValidElement, type ReactNode } from "react";
import * as runtime from "react/jsx-runtime";
import { evaluate } from "@mdx-js/mdx";
import defaults from "fumadocs-ui/mdx";
import type { MDXComponents } from "mdx/types";
import type { TOCItemType } from "fumadocs-core/toc";
import type { Root } from "hast";
import { toString } from "hast-util-to-string";
import { visit } from "unist-util-visit";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import Link from "next/link";
import { counterparts, pages, read, resolveLink } from "@/lib/source";
import { headingId } from "@/lib/heading-id";
import { basePath } from "@/lib/site.mjs";
import { graphs } from "@/data/graphs";
import { Graph } from "./diagrams/graph";
import { Mermaid } from "./diagrams/mermaid";
import { Example } from "./shared/example";
import { Callout } from "./shared/callout";
import { Definition } from "./mathematics/definition";
import { Status, StatusBadge, StatusLegend } from "./proposal/status";
import { DecisionMeta, DecisionRegister } from "./proposal/decisions";
import { LogoGallery } from "./proposal/logos";
import { DependencyExplorer } from "./interactive/dependencies";
import { SweepExplorer } from "./interactive/sweep";
import { SamplingLab } from "./sampling/lab";
import { architecture } from "./benchmark/architecture";
import { measurement } from "./benchmark/measurement";
import { optimization } from "./benchmark/optimization";
import { systems } from "./benchmark/systems";
import { features } from "./features";
import { canonical } from "./canonical";
import { performanceData } from "./performance-data";
import { configuration } from "./configuration";
import { multistream } from "./multistream";
import { visualization } from "./visualization";
import { multiVenue } from "./multi-venue";
import { governance } from "./governance";
import { ParameterTable, Provenance, WorkedExample } from "./sampling/spec";
import { SchedulingDemo } from "./interactive/scheduling";
import { ExecutionStrategies } from "./execution/strategies";
import { ReplayDemo } from "./interactive/replay";
import { OfiStepper } from "./interactive/ofi";
import { VpinBuckets } from "./interactive/vpin";
import { ApprovalExplorer } from "./interactive/approval";
import { BranchFlow } from "./interactive/branches";
import { ComponentMatrix } from "./interactive/inventory";
import { Composition } from "./interactive/composition";
import { PipelineScenarios } from "./interactive/scenarios";
import { GapTimeline } from "./interactive/gap";
import { TerminalPreview } from "./terminal/preview";

function Diagram({ name }: { name: string }) {
  if (!Object.hasOwn(graphs, name)) throw Error("Unknown diagram " + name);
  return <Graph spec={graphs[name as keyof typeof graphs]} />;
}

function Pre({ children }: { children?: ReactNode }) {
  const child = Children.toArray(children)[0];
  if (
    isValidElement<{
      className?: string;
      children: string;
      "data-meta"?: string;
    }>(child) &&
    typeof child.props.children === "string"
  ) {
    const { className, children: text } = child.props;
    if (className === "language-mermaid")
      return <Mermaid definition={text} caption={child.props["data-meta"]} />;
    return (
      <Example
        language={className?.replace(/^language-/, "") ?? "text"}
        source={text.replace(/\n$/, "")}
      />
    );
  }
  return <defaults.pre>{children}</defaults.pre>;
}

// Compile trusted repository sources during static generation.
export async function renderPage(file: string) {
  const toc: TOCItemType[] = [];
  const used = new Set<string>();
  function headings() {
    return (tree: Root) => {
      visit(tree, "element", (node) => {
        if (node.tagName === "code" && node.data?.meta)
          node.properties["data-meta"] = String(node.data.meta);
        if (!/^h[1-6]$/.test(node.tagName)) return;
        const title = toString(node);
        const id = headingId(title, used);
        node.properties.id = id;
        const depth = Number(node.tagName[1]);
        if (depth === 2 || depth === 3)
          toc.push({ title, url: "#" + id, depth });
      });
    };
  }
  const { meta, body } = read(file);
  const { default: Content } = await evaluate(body, {
    ...runtime,
    format: file.endsWith(".md") ? "md" : "mdx",
    remarkPlugins: [remarkGfm, remarkMath],
    rehypePlugins: [headings, rehypeKatex],
  });
  const page = pages.find((p) => p.file === file)!;
  const { status, section } = page;
  const related = counterparts(page);
  const note =
    meta.note ??
    (section === "documentation/next"
      ? "Next · unreleased · no human review recorded"
      : "Design proposal · Open for discussion");
  const components: MDXComponents = {
    ...defaults,
    h1: (props) => (
      <>
        <defaults.h1 {...props} />
        {status && (
          <p className="page-status not-prose">
            <StatusBadge value={status} />
            <span>{note}</span>
          </p>
        )}
        {related.length > 0 && (
          <p className="counterparts not-prose">
            <span>
              {section === "proposal" ? "Implementation:" : "Design proposal:"}
            </span>
            {related.map((p) => (
              <Link key={p.url} href={p.url} prefetch={false}>
                {p.title}
              </Link>
            ))}
          </p>
        )}
      </>
    ),
    table: (props) => (
      <div className="table-scroll" tabIndex={0}>
        <table {...props} />
      </div>
    ),
    pre: Pre,
    img: ({ src, alt, ...props }) => (
      <img {...props} alt={alt ?? ""} src={resolveLink(file, String(src))} />
    ),
    a: ({ href, ...props }) => {
      const url = resolveLink(file, href ?? "");
      if (url.startsWith(basePath + "/"))
        return <a {...props} href={url} download />;
      if (url.startsWith("/"))
        return <Link {...props} href={url} prefetch={false} />;
      return <a {...props} href={url} />;
    },
    Callout,
    Definition,
    Diagram,
    Status,
    StatusLegend,
    DecisionMeta,
    DecisionRegister,
    LogoGallery,
    DependencyExplorer,
    SweepExplorer,
    SamplingLab,
    ...architecture,
    ...measurement,
    ...optimization,
    ...systems,
    ...features,
    ...canonical,
    ...performanceData,
    ...configuration,
    ...multistream,
    ...visualization,
    ...multiVenue,
    ...governance,
    ParameterTable,
    Provenance,
    WorkedExample,
    SchedulingDemo,
    ExecutionStrategies,
    ReplayDemo,
    OfiStepper,
    VpinBuckets,
    ApprovalExplorer,
    BranchFlow,
    ComponentMatrix,
    Composition,
    PipelineScenarios,
    GapTimeline,
    TerminalPreview,
  };
  return { toc, body: <Content components={components} /> };
}
