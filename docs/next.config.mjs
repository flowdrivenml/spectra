import { basePath } from "./lib/site.mjs";

/** @type {import('next').NextConfig} */
export default {
  output: "export",
  basePath,
  trailingSlash: true,
  images: { unoptimized: true },
  devIndicators: false,
  agentRules: false,
  experimental: { cpus: 4, agentUpgrade: false },
  serverExternalPackages: [
    "@mdx-js/mdx",
    "remark-gfm",
    "remark-math",
    "rehype-katex",
  ],
};
