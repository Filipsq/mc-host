import { HandCoins } from "lucide-react";
import type { Server } from "@prisma/client";
import { db } from "@/lib/db";
import { chipInUrl } from "@/lib/chipIn";
import { formatPrice } from "@/lib/plans";
import { format, type Messages } from "@/i18n/messages";
import CopyButton from "@/components/CopyButton";
import ShareButton from "@/components/ShareButton";
import { setChipInAction } from "./chipInActions";

/** The owner's side of the "zrzutka": turning the link on, sending it, and who put in how much. */
export default async function ChipInCard({ server, locale, all }: { server: Pick<Server, "id" | "name" | "chipInToken">; locale: string; all: Messages }) {
  const t = all.chipIn;
  const list = await db.chipIn.findMany({ where: { serverId: server.id, paidAt: { not: null } }, orderBy: { paidAt: "desc" }, take: 20 });
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "Europe/Warsaw" });
  const url = server.chipInToken ? chipInUrl(server.chipInToken) : null;
  return (
    <section className="card stack" id="zrzutka">
      <div className="stack-tight">
        <h2 className="card-title">
          <HandCoins size={18} aria-hidden /> {t.cardTitle}
        </h2>
        <p className="muted small">{url ? t.cardOn : t.cardOff}</p>
      </div>
      {url && (
        <div className="address-card">
          <span className="address-value chip-in-link">{url.replace(/^https?:\/\//, "")}</span>
          <span className="row">
            <ShareButton text={`${format(t.shareText, { server: server.name })}\n${url}`} label={t.share} copied={t.shared} className="small" />
            <CopyButton text={url} label={all.server.copy} copiedLabel={all.server.copied} />
          </span>
        </div>
      )}
      {list.length > 0 && (
        <ul className="chip-in-list">
          {list.map((c) => (
            <li key={c.id}>
              <span>{c.name}</span>
              <span className="muted small">{date.format(c.paidAt!)}</span>
              <strong>{formatPrice(c.amount / 100, "PLN", locale)}</strong>
            </li>
          ))}
        </ul>
      )}
      <form action={setChipInAction.bind(null, server.id, !url)}>
        <button type="submit" className={url ? "secondary small" : ""}>{url ? t.turnOff : t.turnOn}</button>
      </form>
    </section>
  );
}
