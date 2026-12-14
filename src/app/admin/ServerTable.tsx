import Link from "next/link";
import type { Server } from "@prisma/client";
import { format, type Messages } from "@/i18n/messages";
import { isServerKind } from "@/lib/modpacks";
import { EDITION_NAMES } from "@/lib/editions";
import { addressLabel } from "@/lib/servers";
import { diskLimitMb } from "@/lib/disk";
import { nodes } from "@/lib/nodes";
import type { Live } from "./data";
import { compareSortValues, sortCollator, type SortDir } from "./sortOrder";
import type { Formats } from "./format";
import SortableTable from "./SortableTable";
import { sortable, type ColumnDef } from "./sortable";

export type ServerRow = Server & { owner: { id: string; email: string } };

/** Live data per server, or null while the machines haven't answered yet (the cells then show "…"). */
type LiveMap = Record<string, Live> | null;

type Props = { rows: ServerRow[]; live: LiveMap; all: Messages; f: Formats; showOwner?: boolean };

/** Column keys used in the server list's ?sort= links. */
export const SERVER_SORT_KEYS = ["name", "owner", "type", "plan", "state", "players", "started", "lastPlayed", "ram", "disk", "paidUntil", "created"] as const;
export type ServerSortKey = (typeof SERVER_SORT_KEYS)[number];
/** Columns that need the machines' answer to sort by. */
export const LIVE_SORT_KEYS = new Set<ServerSortKey>(["state", "players", "started", "ram", "disk"]);

type ServerColumn = ColumnDef<ServerRow> & { key: ServerSortKey };


const PLAN_ORDER = { FREE: 0, STARTER: 1, STANDARD: 2, PRO: 3, MAX: 4 } as const;

function serverColumns({ live: liveMap, all, f, showOwner = true }: Omit<Props, "rows">): ServerColumn[] {
  const t = all.admin;
  const severalMachines = nodes().length > 1;
  const loading = liveMap === null;
  const live = liveMap ?? {};
  const dash = loading ? "…" : "–";
  const defs: (ServerColumn | false)[] = [
      {
        key: "name",
        label: t.columns.server,
        value: (s) => s.name,
        cell: (s) => (
          <td>
            <Link href={`/admin/servers/${s.id}`}>{s.name}</Link>
            <div className="mono muted small">{addressLabel(s)}</div>
          </td>
        ),
      },
      showOwner && {
        key: "owner",
        label: t.columns.owner,
        value: (s) => s.owner.email,
        cell: (s) => (
          <td>
            <Link href={`/admin/users/${s.owner.id}`} className="email">
              <Email address={s.owner.email} />
            </Link>
          </td>
        ),
      },
      {
        key: "type",
        label: t.columns.type,
        value: (s) => `${EDITION_NAMES[s.edition]} ${s.kind}`,
        cell: (s) => (
          <td className="type-cell">
            {EDITION_NAMES[s.edition]}
            {s.edition === "JAVA" && isServerKind(s.kind) && s.kind !== "vanilla" && (
              <div className="muted small">{s.kind === "modpack" ? (s.modpackTitle ?? s.modpack) : all.server.kinds[s.kind]}</div>
            )}
          </td>
        ),
      },
      {
        key: "plan",
        label: t.columns.plan,
        desc: true,
        value: (s) => PLAN_ORDER[s.plan] * 1e6 + s.memoryMb,
        cell: (s) => (
          <td className="nowrap">
            {all.plans[s.plan]} · {f.gb(s.memoryMb)}
            {s.adminTest && <div className="muted small">{t.testServer}</div>}
          </td>
        ),
      },
      {
        key: "state",
        label: t.columns.state,
        value: (s) => (loading ? null : all.server.live[live[s.id]?.state ?? "unknown"]),
        cell: (s) => (
          <td>
            <span className={`badge ${live[s.id]?.state ?? "unknown"}`}>{loading ? "…" : all.server.live[live[s.id]?.state ?? "unknown"]}</span>
            {severalMachines && (
              <div className="muted small nowrap">
                <Link href={`/admin/servers?node=${encodeURIComponent(s.node)}`}>{format(t.onMachine, { node: s.node })}</Link>
              </div>
            )}
          </td>
        ),
      },
      {
        key: "players",
        label: t.columns.players,
        desc: true,
        value: (s) => live[s.id]?.players,
        cell: (s) => {
          const l = live[s.id];
          return <td className="nowrap">{l?.players !== undefined ? (l.maxPlayers ? `${l.players} / ${l.maxPlayers}` : l.players) : dash}</td>;
        },
      },
      {
        // Longest running first; started earlier means a smaller date.
        key: "started",
        label: t.columns.startedAgo,
        desc: true,
        value: (s) => (live[s.id]?.startedAt ? -live[s.id]!.startedAt!.getTime() : null),
        cell: (s) => <td className="nowrap">{live[s.id]?.startedAt ? f.ago(live[s.id]!.startedAt!) : dash}</td>,
      },
      {
        key: "lastPlayed",
        label: t.columns.lastPlayed,
        desc: true,
        value: (s) => s.lastPlayedAt,
        cell: (s) => <td className="nowrap">{f.ago(s.lastPlayedAt)}</td>,
      },
      {
        key: "ram",
        label: t.columns.ramNow,
        desc: true,
        value: (s) => live[s.id]?.memoryUsedMb,
        cell: (s) => <td className="nowrap">{live[s.id]?.memoryUsedMb !== undefined ? f.gb(live[s.id]!.memoryUsedMb!) : dash}</td>,
      },
      {
        key: "disk",
        label: t.columns.disk,
        desc: true,
        value: (s) => live[s.id]?.diskMb,
        cell: (s) => {
          const l = live[s.id];
          return (
            <td className={`nowrap${l?.diskMb !== undefined && l.diskMb > diskLimitMb(s) ? " over" : ""}`}>
              {l?.diskMb !== undefined ? `${f.size(l.diskMb)} / ${f.size(diskLimitMb(s))}` : dash}
            </td>
          );
        },
      },
      {
        key: "paidUntil",
        label: t.columns.paidUntil,
        desc: true,
        value: (s) => (s.plan !== "FREE" ? s.paidUntil : null),
        // Date and time on two lines keep this column narrow.
        cell: (s) => (
          <td className="nowrap">
            {s.plan !== "FREE" && s.paidUntil ? (
              <>
                {f.date(s.paidUntil)}
                <div className="muted small">{f.time(s.paidUntil)}</div>
              </>
            ) : (
              "–"
            )}
          </td>
        ),
      },
      {
        key: "created",
        label: t.columns.created,
        desc: true,
        value: (s) => s.createdAt,
        cell: (s) => <td className="nowrap">{f.date(s.createdAt)}</td>,
      },
    ];
  return defs.filter((d): d is ServerColumn => !!d);
}

export default function ServerTable({ rows, live, all, f, showOwner = true }: Props) {
  if (rows.length === 0) return <p className="muted">{all.admin.noServers}</p>;
  const table = sortable<ServerRow>(serverColumns({ live, all, f, showOwner }), rows, (s) => s.id);
  return (
    <div className="table-scroll card flush">
      <SortableTable id={showOwner ? "servers" : "servers-of-user"} locale={f.locale} {...table} />
    </div>
  );
}

export type ServerSort = { key: ServerSortKey; dir: SortDir };

/** Every matching server in the order a header asks for (newest first when none); the list's pages are cut from this. */
export function sortServers(rows: ServerRow[], sort: ServerSort | null, opts: Omit<Props, "rows">): ServerRow[] {
  if (!sort) return rows;
  const col = serverColumns(opts).find((c) => c.key === sort.key);
  if (!col?.value) return rows;
  const value = (s: ServerRow) => {
    const v = col.value!(s);
    return v instanceof Date ? v.getTime() : (v ?? null);
  };
  const collator = sortCollator(opts.f.locale);
  return rows
    .map((row) => ({ row, v: value(row) }))
    .sort((a, b) => compareSortValues(a.v, b.v, sort.dir, collator))
    .map((x) => x.row);
}

/**
 * One page of the admin server list. The server already sorted and cut it;
 * the headers are links that sort every server, not just this page.
 */
export function PagedServerTable({ rows, live, all, f, sort, sortHref }: Omit<Props, "showOwner"> & { sort: ServerSort | null; sortHref: (sort: ServerSort) => string }) {
  if (rows.length === 0) return <p className="muted">{all.admin.noServers}</p>;
  const cols = serverColumns({ live, all, f });
  const table = sortable<ServerRow>(cols, rows, (s) => s.id);
  const activeCol = sort ? cols.findIndex((c) => c.key === sort.key) : -1;
  const hrefs = cols.map((c) =>
    c.value ? sortHref({ key: c.key, dir: sort?.key === c.key ? (sort.dir === "asc" ? "desc" : "asc") : c.desc ? "desc" : "asc" }) : null,
  );
  return (
    <div className="table-scroll card flush">
      <SortableTable
        id="servers"
        locale={f.locale}
        {...table}
        server={{ active: activeCol >= 0 && sort ? { col: activeCol, dir: sort.dir } : null, hrefs }}
      />
    </div>
  );
}

/** An e-mail that wraps only after the @, so it splits into two readable halves instead of mid-word. */
function Email({ address }: { address: string }) {
  const at = address.indexOf("@");
  if (at < 0) return address;
  return (
    <>
      {address.slice(0, at + 1)}
      <wbr />
      {address.slice(at + 1)}
    </>
  );
}
