// A small Markdown reader for agent drafts: headings, lists, quotes, tables
// and **bold**. It builds React elements only and never injects HTML, so text
// from a file or an agent cannot run as code (PRD X1).

import type { ReactNode } from "react";

function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") && part.length > 4 ? <strong key={i}>{part.slice(2, -2)}</strong> : part,
  );
}

type Block =
  | { kind: "h"; text: string }
  | { kind: "p"; text: string }
  | { kind: "quote"; lines: string[] }
  | { kind: "ul" | "ol"; items: string[] }
  | { kind: "table"; rows: string[][] };

export function parse(md: string): Block[] {
  const blocks: Block[] = [];
  for (const raw of md.split("\n")) {
    const line = raw.trimEnd();
    const last = blocks[blocks.length - 1];
    if (!line.trim()) {
      blocks.push({ kind: "p", text: "" });
      continue;
    }
    const h = line.match(/^#{1,4}\s+(.*)$/);
    const ul = line.match(/^\s*[-*]\s+(.*)$/);
    const ol = line.match(/^\s*\d+\.\s+(.*)$/);
    const quote = line.match(/^>\s?(.*)$/);
    if (h) blocks.push({ kind: "h", text: h[1] });
    else if (ul) last?.kind === "ul" ? last.items.push(ul[1]) : blocks.push({ kind: "ul", items: [ul[1]] });
    else if (ol) last?.kind === "ol" ? last.items.push(ol[1]) : blocks.push({ kind: "ol", items: [ol[1]] });
    else if (quote) last?.kind === "quote" ? last.lines.push(quote[1]) : blocks.push({ kind: "quote", lines: [quote[1]] });
    else if (line.startsWith("|")) {
      const cells = line.split("|").slice(1, -1).map((c) => c.trim());
      if (cells.every((c) => /^:?-+:?$/.test(c))) continue; // the |---| separator
      last?.kind === "table" ? last.rows.push(cells) : blocks.push({ kind: "table", rows: [cells] });
    } else blocks.push({ kind: "p", text: line });
  }
  // Blank lines only separate blocks.
  return blocks.filter((b) => !(b.kind === "p" && b.text === ""));
}

export function Markdown({ text, className = "" }: { text: string; className?: string }) {
  return (
    <div className={`md ${className}`}>
      {parse(text).map((b, i) => {
        switch (b.kind) {
          case "h":
            return <h4 key={i}>{inline(b.text)}</h4>;
          case "p":
            return <p key={i}>{inline(b.text)}</p>;
          case "quote":
            return (
              <blockquote key={i}>
                {b.lines.map((l, j) => (
                  <p key={j}>{inline(l)}</p>
                ))}
              </blockquote>
            );
          case "ul":
          case "ol": {
            const List = b.kind;
            return (
              <List key={i}>
                {b.items.map((it, j) => (
                  <li key={j}>{inline(it.replace(/^\[ \]\s*/, "☐ "))}</li>
                ))}
              </List>
            );
          }
          case "table":
            return (
              <table key={i}>
                <thead>
                  <tr>
                    {b.rows[0].map((c, j) => (
                      <th key={j}>{inline(c)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {b.rows.slice(1).map((r, j) => (
                    <tr key={j}>
                      {r.map((c, k) => (
                        <td key={k}>{inline(c)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            );
        }
      })}
    </div>
  );
}
