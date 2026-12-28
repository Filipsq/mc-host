import { requireAdmin } from "@/lib/admin";
import { db } from "@/lib/db";
import { getMessages, getPreferences } from "@/i18n/server";
import { format } from "@/i18n/messages";
import { DIAG_KEEP_DAYS } from "@/lib/diag";
import DiagKeyForm from "./DiagKeyForm";

/** Claude's read-only access to the diagnostics (src/lib/diag.ts): the key, how to set it up, and what was asked. */
export default async function AdminClaudePage() {
  await requireAdmin();
  const [t, { locale }, key, calls] = await Promise.all([
    getMessages().then((all) => all.admin.claude),
    getPreferences(),
    db.diagKey.findUnique({ where: { id: "main" } }),
    db.diagCall.findMany({ orderBy: { at: "desc" }, take: 100 }),
  ]);
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "medium", timeZone: "Europe/Warsaw" });
  return (
    <div className="stack">
      <section className="card stack">
        <h2>{t.title}</h2>
        <p className="muted">{t.intro}</p>
        <DiagKeyForm hasKey={key !== null} t={t} />
        {key && <p className="muted small">{key.lastUsedAt ? format(t.lastUsed, { date: date.format(key.lastUsedAt) }) : t.neverUsed}</p>}
      </section>
      <section className="card stack">
        <h3>{t.stepsTitle}</h3>
        <ol className="stack">
          {t.steps.map((step, i) => (
            <li key={step}>
              <strong>{i + 1}.</strong> {step}
            </li>
          ))}
        </ol>
        <p>
          <a href="https://claude.ai/code" target="_blank" rel="noreferrer">
            claude.ai/code
          </a>
        </p>
      </section>
      <section className="card stack">
        <h3>{t.callsTitle}</h3>
        <p className="muted small">{format(t.callsHint, { days: DIAG_KEEP_DAYS })}</p>
        {calls.length === 0 ? (
          <p className="muted">{t.noCalls}</p>
        ) : (
          <div className="table-scroll short">
            <table>
              <thead>
                <tr>
                  <th>{t.when}</th>
                  <th>{t.asked}</th>
                  <th>{t.result}</th>
                </tr>
              </thead>
              <tbody>
                {calls.map((c) => (
                  <tr key={c.id}>
                    <td>{date.format(c.at)}</td>
                    <td className="mono">{c.path}</td>
                    <td>
                      {c.status} · {(c.ms / 1000).toFixed(1)} s
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
