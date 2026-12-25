import { Fragment } from "react";
import { CodePanel } from "./copy";
import { tokenize } from "./highlight";

const labels: Record<string, string> = {
  rust: "Rust",
  python: "Python",
  text: "Text",
  bash: "Shell",
};

export async function Example({
  language,
  source,
}: {
  language: string;
  source: string;
}) {
  const rows = await tokenize(source, language);
  return (
    <CodePanel label={labels[language] ?? language.toUpperCase()}>
      <code>
        {rows.map((tokens, i) => (
          <Fragment key={i}>
            {i > 0 && "\n"}
            <span className="line">
              {tokens.map(({ content, color, offset }) => (
                <span key={offset} style={{ color }}>
                  {content}
                </span>
              ))}
            </span>
          </Fragment>
        ))}
      </code>
    </CodePanel>
  );
}
