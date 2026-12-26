import { DocsPage, DocsBody } from "fumadocs-ui/layouts/docs/page";
import { DocsLayout } from "fumadocs-ui/layouts/docs";
import { notFound } from "next/navigation";
import { pages, trees } from "@/lib/source";
import { sharing } from "@/lib/metadata";
import { options } from "@/lib/layout.shared";
import type { Section } from "@/lib/sections";
import { renderPage } from "@/components/mdx";

// Each section is its own route with its own sidebar. The proposal is the
// catch-all; the others live below the path that names them.
type Props = { params: Promise<{ slug?: string[] }> };

export function sectionRoute(section: Section) {
  const prefix = section === "proposal" ? "" : section;
  const own = pages.filter((p) => p.section === section);
  async function selected({ params }: Props) {
    const rest = (await params).slug ?? [];
    const slug = [prefix, ...rest].filter(Boolean).join("/");
    return own.find((p) => p.slug === slug) ?? notFound();
  }
  return {
    Layout({ children }: { children: React.ReactNode }) {
      return (
        <DocsLayout
          tree={trees[section]}
          {...options}
          // Hundreds of feature pages: do not prefetch every visible link.
          sidebar={{ prefetch: false }}
        >
          {children}
        </DocsLayout>
      );
    },
    generateStaticParams() {
      return own.map((p) => ({
        slug: p.slug.slice(prefix.length).split("/").filter(Boolean),
      }));
    },
    async generateMetadata(props: Props) {
      const page = await selected(props);
      return sharing(page.title, page.description, page.slug);
    },
    async Page(props: Props) {
      const page = await selected(props);
      const { body, toc } = await renderPage(page.file);
      return (
        <DocsPage
          toc={toc}
          full={page.wide}
          breadcrumb={{ includePage: true, className: "path" }}
          footer={{ enabled: true, className: "adjacent" }}
        >
          <DocsBody>{body}</DocsBody>
        </DocsPage>
      );
    },
  };
}
