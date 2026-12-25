import { cpSync, copyFileSync, mkdirSync, rmSync } from "node:fs";

// Mirror content assets into the public directory. Source pages are never copied.
rmSync("public", { recursive: true, force: true });
cpSync("content/assets", "public/assets", { recursive: true });
copyFileSync(
  "node_modules/mermaid/dist/mermaid.min.js",
  "public/assets/mermaid.min.js",
);

// Distribute the notices for the bundled typefaces and diagram runtime.
mkdirSync("public/assets/licenses", { recursive: true });
for (const name of [
  "@fontsource-variable/source-serif-4",
  "@fontsource-variable/source-sans-3",
  "@fontsource-variable/jetbrains-mono",
  "katex",
  "mermaid",
]) {
  copyFileSync(
    "node_modules/" + name + "/LICENSE",
    "public/assets/licenses/" + name.split("/").at(-1) + ".txt",
  );
}
