import { motdParts } from "@/lib/motd";

/** The description as the Minecraft server list draws it: & colours, bold, italics and the rest. */
export default function MotdPreview({ motd, label }: { motd: string; label: string }) {
  return (
    <span className="motd-preview" aria-label={label}>
      <span className="motd-preview-label">{label}</span>
      <span className="motd-preview-text">
        {motdParts(motd).map((p, i) => (
          <span
            key={i}
            style={{
              color: p.color,
              fontWeight: p.bold ? 700 : undefined,
              fontStyle: p.italic ? "italic" : undefined,
              textDecoration: [p.underline && "underline", p.strike && "line-through"].filter(Boolean).join(" ") || undefined,
              filter: p.obfuscated ? "blur(3px)" : undefined,
            }}
          >
            {p.text}
          </span>
        ))}
      </span>
    </span>
  );
}
