import Link from "next/link";
import { Fragment } from "react";

// Renders guide text from lib/guides: [text](/path) becomes a link, consecutive
// lines starting with "- " become one list, lines starting with "1. " one numbered
// list, and "![caption](/pomoc/x.png)" a panel screenshot with its caption.

export function Inline({ text }: { text: string }) {
  const parts = text.split(/(\[[^\]]+\]\([^)]+\))/g);
  return (
    <>
      {parts.map((part, i) => {
        const m = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
        return m ? <Link key={i} href={m[2]}>{m[1]}</Link> : <Fragment key={i}>{part}</Fragment>;
      })}
    </>
  );
}

// Panel screenshots in public/pomoc are 1180 wide; these are square, the rest 1180x760.
const SQUARE = new Set(["dodatki", "dostep-znajomych", "kod-tworcy", "kopie", "minigry", "paczka-tekstur", "polaczone-serwery", "ulepsz-plan"]);

function Screenshot({ caption, src }: { caption: string; src: string }) {
  const name = src.split("/").pop()?.replace(/\.png$/, "") ?? "";
  return (
    <figure className="guide-shot">
      {/* eslint-disable-next-line @next/next/no-img-element -- static screenshot with fixed size */}
      <img src={src} alt={caption} width={1180} height={SQUARE.has(name) ? 1180 : 760} loading="lazy" decoding="async" />
      <figcaption className="muted small">{caption}</figcaption>
    </figure>
  );
}

type Block = string | { list: "ul" | "ol"; items: string[] } | { caption: string; src: string };

export default function GuideText({ lines }: { lines: string[] }) {
  const blocks: Block[] = [];
  for (const line of lines) {
    const img = line.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
    const list = line.startsWith("- ") ? "ul" : line.startsWith("1. ") ? "ol" : null;
    const last = blocks[blocks.length - 1];
    if (img) blocks.push({ caption: img[1], src: img[2] });
    else if (list && typeof last === "object" && "list" in last && last.list === list) last.items.push(line.slice(list === "ul" ? 2 : 3));
    else if (list) blocks.push({ list, items: [line.slice(list === "ul" ? 2 : 3)] });
    else blocks.push(line);
  }
  return (
    <>
      {blocks.map((b, i) => {
        if (typeof b === "string") return <p key={i}><Inline text={b} /></p>;
        if ("src" in b) return <Screenshot key={i} {...b} />;
        const items = b.items.map((item) => <li key={item}><Inline text={item} /></li>);
        return b.list === "ol" ? <ol key={i}>{items}</ol> : <ul key={i}>{items}</ul>;
      })}
    </>
  );
}

// Strips [text](/path) to text, for structured data.
export const plainText = (text: string) => text.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
