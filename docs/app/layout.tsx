import { RootProvider } from "fumadocs-ui/provider/next";
import Search from "@/components/shared/search";
import { SectionBar } from "@/components/shared/section-bar";
import { basePath } from "@/lib/site.mjs";
import "katex/dist/katex.min.css";
import "@xyflow/react/dist/style.css";
import "./global.css";
// Loaded last so the art direction wins over the base styles.
import "./theme.css";
import "./foundations.css";
import "./lab.css";
import "./bench-architecture.css";
import "./bench-measurement.css";
import "./bench-optimization.css";
import "./bench-systems.css";
import "./features.css";
import "./diagram.css";
import "./canonical.css";
import "./visualization.css";
import "./engineering.css";
import "./sections.css";

export const metadata = {
  title: { default: "Spectra", template: "%s · Spectra" },
  icons: { icon: basePath + "/assets/mark.svg" },
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="flex flex-col min-h-screen">
        <RootProvider
          theme={{ defaultTheme: "dark", enableSystem: false }}
          search={{ SearchDialog: Search }}
        >
          <SectionBar />
          {children}
        </RootProvider>
      </body>
    </html>
  );
}
