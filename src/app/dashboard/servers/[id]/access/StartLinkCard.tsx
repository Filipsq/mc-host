import { Play } from "lucide-react";
import type { Server } from "@prisma/client";
import { startUrl } from "@/lib/startLink";
import { discordInviteUrl, discordOn } from "@/lib/discord";
import { format, type Messages } from "@/i18n/messages";
import CopyButton from "@/components/CopyButton";
import ShareButton from "@/components/ShareButton";
import { setStartLinkAction } from "./actions";

/** The link friends without an account can start the server with. */
export default function StartLinkCard({ server, all }: { server: Pick<Server, "id" | "name" | "startToken">; all: Messages }) {
  const t = all.startLink;
  const url = server.startToken ? startUrl(server.startToken) : null;
  return (
    <section className="card stack" id="link-do-startu">
      <div className="stack-tight">
        <h2 className="card-title">
          <Play size={18} aria-hidden /> {t.cardTitle}
        </h2>
        <p className="muted small">{url ? t.cardOn : t.cardOff}</p>
      </div>
      {url && (
        <div className="address-card">
          <span className="address-value chip-in-link">{url.replace(/^https?:\/\//, "")}</span>
          <span className="row">
            <ShareButton text={`${format(t.shareText, { server: server.name })}\n${url}`} label={all.joinHelp.share} copied={all.joinHelp.shared} className="small" />
            <CopyButton text={url} label={all.server.copy} copiedLabel={all.server.copied} />
          </span>
        </div>
      )}
      {url && discordOn() && (
        <details className="join-help">
          <summary>{all.discord.title}</summary>
          <ol>
            <li>
              <a href={discordInviteUrl()} target="_blank" rel="noopener">{all.discord.add}</a>
            </li>
            <li>{all.discord.connect}</li>
            <li>{all.discord.use}</li>
          </ol>
        </details>
      )}
      <form action={setStartLinkAction.bind(null, server.id, !url)}>
        <button type="submit" className="secondary small">{url ? t.turnOff : t.turnOn}</button>
      </form>
    </section>
  );
}
