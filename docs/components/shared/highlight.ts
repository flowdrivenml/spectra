import { createCssVariablesTheme, createHighlighterCore } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import bash from "shiki/langs/shellscript.mjs";
import json from "shiki/langs/json.mjs";
import python from "shiki/langs/python.mjs";
import rust from "shiki/langs/rust.mjs";
import toml from "shiki/langs/toml.mjs";
import yaml from "shiki/langs/yaml.mjs";

const theme = createCssVariablesTheme({ fontStyle: false });
const highlighter = createHighlighterCore({
  themes: [theme],
  langs: [bash, json, python, rust, toml, yaml],
  engine: createJavaScriptRegexEngine(),
});
const aliases: Record<string, string> = {
  bash: "shellscript",
  sh: "shellscript",
  shell: "shellscript",
  yml: "yaml",
};

export async function tokenize(source: string, language: string) {
  const grammar = await highlighter;
  const requested = aliases[language] ?? language;
  const lang = grammar.getLoadedLanguages().includes(requested)
    ? requested
    : "text";
  return grammar.codeToTokens(source, { lang, theme: theme.name! }).tokens;
}
