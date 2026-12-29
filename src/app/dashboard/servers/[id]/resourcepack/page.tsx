import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { getMessages, getPreferences } from "@/i18n/server";
import { allows, getServerAccess } from "@/lib/access";
import { getLiveDetailsOnce } from "@/lib/servers";
import { PACKS_MAX, PACK_MAX_BYTES, uploadedPacks } from "@/lib/resourcePack";
import PanelTitle from "../PanelTitle";
import PackForm from "./PackForm";
import { panelTitle } from "@/lib/panelTitle";

export const generateMetadata = panelTitle((t) => t.resourcePack.title);

// The resource pack (texture pack) players' games download on joining a Java
// server: one or more .zip files uploaded here or a link to one, whether players must take it, and the line the
// game shows with the question (src/lib/resourcePack.ts).
export default async function ResourcePackPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session?.user?.id) redirect("/login");
  const { id } = await params;
  const access = await getServerAccess(id, session.user.id);
  if (!access || !allows(access, "settings") || access.server.edition !== "JAVA") notFound();
  const { server } = access;
  const [all, { locale }, { live }] = await Promise.all([getMessages(), getPreferences(), getLiveDetailsOnce(server.id, server.status)]);
  const t = all.resourcePack;

  return (
    <div className="wide-form stack">
      <PanelTitle page="resourcepack">{t.title}</PanelTitle>
      <p className="muted">{t.intro}</p>
      <PackForm
        serverId={server.id}
        initial={{
          url: server.resourcePack ?? "",
          packs: uploadedPacks(server).map(({ id, name, size }) => ({ id, name, size })),
          required: server.resourcePackRequired,
          prompt: server.resourcePackPrompt,
        }}
        maxBytes={PACK_MAX_BYTES}
        maxPacks={PACKS_MAX}
        locale={locale}
        running={live === "online" || live === "starting"}
        t={t}
      />
      <section className="card stack">
        <h2 className="card-title">{t.howTitle}</h2>
        <ol className="stack-tight">
          {t.how.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        <p className="muted small">{t.bedrockNote}</p>
      </section>
    </div>
  );
}
