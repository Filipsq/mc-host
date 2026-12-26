import Link from "next/link";
import { Archive, SquareTerminal } from "lucide-react";
import type { Messages } from "@/i18n/messages";

/** On every page of a crashed server: what happened in plain words, and where to go from here. */
export default function CrashNotice({ id, console: seesConsole, backups, t }: { id: string; console: boolean; backups: boolean; t: Messages["server"]["crash"] }) {
  return (
    <div className="notice error-notice stack-tight" role="status">
      <strong>{t.title}</strong>
      <span>{seesConsole ? t.text : t.textFriend}</span>
      {seesConsole && (
        <span className="row-inline wrap">
          <Link className="button secondary small" href={`/dashboard/servers/${id}/console`}>
            <SquareTerminal size={16} aria-hidden /> {t.console}
          </Link>
          {backups && (
            <Link className="button secondary small" href={`/dashboard/servers/${id}/backups`}>
              <Archive size={16} aria-hidden /> {t.backups}
            </Link>
          )}
        </span>
      )}
    </div>
  );
}
