import Link from "next/link";
import type { Messages } from "@/i18n/messages";

/** "← Poprzednia  2 / 7  Następna →" under a long admin list, with what it lists ("Strona 2 z 7 (340 serwerów)"). */
export default function AdminPagination({ page, totalPages, info, link, t }: { page: number; totalPages: number; info: string; link: (page: number) => string; t: Messages["admin"] }) {
  return (
    <nav className="admin-pagination card flush" aria-label="Pagination">
      <span className="muted small">{info}</span>
      <div className="admin-pagination-buttons">
        {page > 1 ? (
          <Link href={link(page - 1)} className="button secondary small">
            ← {t.pagePrev}
          </Link>
        ) : (
          <span className="button secondary small disabled" aria-disabled="true">
            ← {t.pagePrev}
          </span>
        )}
        <span className="small muted mono" style={{ margin: "0 6px" }}>
          {page} / {totalPages}
        </span>
        {page < totalPages ? (
          <Link href={link(page + 1)} className="button secondary small">
            {t.pageNext} →
          </Link>
        ) : (
          <span className="button secondary small disabled" aria-disabled="true">
            {t.pageNext} →
          </span>
        )}
      </div>
    </nav>
  );
}
