import type { Metadata } from "next";
import { notFound } from "next/navigation";
import AutoRefresh from "@/components/AutoRefresh";
import { crossplayAddress, getLiveState, joinAddress } from "@/lib/servers";
import { latestVersionNumber } from "@/lib/addonVersions";
import { joinHelp } from "@/lib/joinSteps";
import { canStartByLink, serverByStartToken } from "@/lib/startLink";
import { censor } from "@/lib/profanity";
import { getMessages } from "@/i18n/server";
import StartButton from "./StartButton";

type Props = { params: Promise<{ token: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const [{ token }, all] = await Promise.all([params, getMessages()]);
  const server = await serverByStartToken(token);
  // For the preview in a chat; kept out of search, since the link is for friends.
  return { title: server ? censor(server.name) : undefined, description: all.startLink.description, robots: { index: false } };
}

/** Where friends turn the server on, without an account, and see how to get in. */
export default async function StartPage({ params }: Props) {
  const [{ token }, all] = await Promise.all([params, getMessages()]);
  const server = await serverByStartToken(token);
  if (!server) notFound();
  const t = all.startLink;
  const [live, latest] = await Promise.all([
    getLiveState(server),
    server.edition === "JAVA" && server.version === "LATEST" ? latestVersionNumber(server.kind) : undefined,
  ]);
  const { steps, phones } = joinHelp({
    // The password isn't shown here: the link may travel further than the owner meant.
    server: { ...server, name: censor(server.name), serverPassword: "" },
    version: server.version === "LATEST" ? (latest ?? all.settings.latest) : server.version,
    address: joinAddress(server),
    bedrock: crossplayAddress(server),
    t: all.joinHelp,
  });
  const queued = !!server.queuedAt && live !== "online" && live !== "starting";
  const up = live === "online" || live === "starting" || live === "restarting";
  const open = canStartByLink(server);
  return (
    <main className="narrow stack">
      <div className="stack-tight">
        <h1 className="chip-in-title">{censor(server.name)}</h1>
        <p>
          <span className={`badge ${live}`}>{all.server.live[live]}</span>
        </p>
      </div>
      {live === "online" ? (
        <p className="notice" role="status">{t.online}</p>
      ) : up ? (
        <p role="status">{t.starting}</p>
      ) : queued ? (
        <p role="status">{t.queued}</p>
      ) : open && live !== "unknown" ? (
        <StartButton token={token} t={t} />
      ) : (
        <p className="notice">{t.errors.closed}</p>
      )}
      <AutoRefresh everyMs={live === "online" ? 30_000 : 5000} />
      <section className="card stack">
        <h2>{all.joinHelp.title}</h2>
        <ol className="join-steps">
          {steps.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
        {phones && <p className="muted small">{phones}</p>}
        {server.serverPassword && <p className="muted small">{t.password}</p>}
      </section>
    </main>
  );
}
