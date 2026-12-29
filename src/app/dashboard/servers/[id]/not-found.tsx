import Link from "next/link";
import { getMessages } from "@/i18n/server";
import ServerHomeLink from "./ServerHomeLink";

/**
 * A panel page this person may not open, or that this server doesn't have (its
 * page answers notFound). The same words for a server that isn't theirs at all,
 * so an address never tells whether such a server exists.
 */
export default async function NoPage() {
  const t = (await getMessages()).noPage;
  return (
    <div className="card stack">
      <h2>{t.title}</h2>
      <p className="muted">{t.text}</p>
      <div className="row">
        <ServerHomeLink label={t.server} />
        <Link className="button secondary" href="/dashboard">{t.servers}</Link>
      </div>
    </div>
  );
}
