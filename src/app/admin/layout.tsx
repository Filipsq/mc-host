import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin";
import { db } from "@/lib/db";
import { stripeTestMode } from "@/lib/stripe";
import { getMessages } from "@/i18n/server";
import AdminNav from "./AdminNav";
import SupportWatch from "./SupportWatch";
import { openReportCount, unseenPings } from "@/lib/lobby";
import { waitingCount } from "@/lib/support";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getMessages()).admin.title, robots: { index: false } };
}

// Every page checks for an admin too: a layout alone doesn't guard what its pages return.
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await requireAdmin();
  const [t, waiting, unchecked, reports, pings] = await Promise.all([
    getMessages().then((all) => all.admin),
    waitingCount(),
    db.review.count({ where: { checkedAt: null } }),
    openReportCount(),
    unseenPings(session.user!.id!),
  ]);
  return (
    <main className="stack admin">
      <header className="admin-head">
        <h1>{t.title}</h1>
        <form action="/admin/search" role="search">
          <input name="q" type="search" placeholder={t.quickSearch.placeholder} aria-label={t.search} />
        </form>
      </header>
      <SupportWatch />
      <AdminNav labels={t.nav} counts={{ support: waiting, reviews: unchecked, chat: reports + pings }} />
      {stripeTestMode() && <p className="notice warn">{t.testMode}</p>}
      {children}
    </main>
  );
}
