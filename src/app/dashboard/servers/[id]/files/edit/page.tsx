import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { getMessages } from "@/i18n/server";
import { getServerFor } from "@/lib/access";
import { AgentError, openFile } from "@/lib/agent";
import { canChangeFiles, EDIT_MAX_BYTES } from "@/lib/files";
import { fileVersion } from "@/lib/fileVersion";
import { NBT_FILE, NbtError, toSnbt, unpackNbt } from "@/lib/nbt";
import FileEditor from "./FileEditor";
import { panelTitle } from "@/lib/panelTitle";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ path?: string }> };

export const generateMetadata = panelTitle((t) => t.files.title);

export default async function EditFilePage({ params, searchParams }: Props) {
  const session = await getSession();
  if (!session?.user?.id) redirect("/login");
  const [{ id }, { path = "" }] = await Promise.all([params, searchParams]);
  const server = await getServerFor(id, session.user.id, "files");
  if (!server || !path) notFound();
  const t = (await getMessages()).files;

  const folder = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
  const back = `/dashboard/servers/${server.id}/files${folder ? `?path=${encodeURIComponent(folder)}` : ""}`;
  const text = NBT_FILE.test(path) ? await readNbtText(server.id, path) : await readText(server.id, path);

  return (
    <div className="stack">
      <Link className="back" href={back}>← {t.title}</Link>
      <div>
        <p className="muted small">{t.editing}</p>
        <h2 className="file-title">{path.split("/").at(-1)}</h2>
        {folder && <p className="muted small mono">{path}</p>}
      </div>
      {text === "notFound" ? (
        <p className="notice warn">{t.errors.notFound}</p>
      ) : text === "failed" ? (
        <p className="notice warn">{t.unavailable}</p>
      ) : text === "notText" ? (
        <>
          <p className="notice">{t.notText}</p>
          <a className="button secondary" href={`/api/servers/${server.id}/files?path=${encodeURIComponent(path)}`} download>
            {t.download}
          </a>
        </>
      ) : (
        <>
          {!canChangeFiles(server) && <p className="notice warn">{t.readOnly}</p>}
          {text.nbt && <p className="notice">{t.nbtNote}</p>}
          <FileEditor id={server.id} path={path} initial={text.content} version={text.version} nbt={text.nbt} readOnly={!canChangeFiles(server)} t={t} />
        </>
      )}
    </div>
  );
}

/** A Minecraft data file (level.dat, playerdata, .nbt) as SNBT text, plus how to save it back. */
async function readNbtText(id: string, path: string) {
  try {
    const res = await openFile(id, path, { max: EDIT_MAX_BYTES });
    const bytes = new Uint8Array(await res.arrayBuffer());
    const { packing, root, version } = await unpackNbt(bytes);
    return { version: fileVersion(bytes), content: toSnbt(root.tag) + "\n", nbt: { packing, root: root.name, version } };
  } catch (err) {
    if (err instanceof NbtError) return "notText" as const;
    if (err instanceof AgentError) {
      if (err.status === 404) return "notFound" as const;
      if (err.status === 413 || err.status === 400) return "notText" as const;
    }
    console.error("open nbt file failed", id, path, err);
    return "failed" as const;
  }
}

/** The file as text, or why it can't be edited here. */
async function readText(id: string, path: string) {
  try {
    const res = await openFile(id, path, { max: EDIT_MAX_BYTES });
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.includes(0)) return "notText" as const;
    return { version: fileVersion(bytes), content: new TextDecoder("utf-8", { fatal: true }).decode(bytes), nbt: undefined };
  } catch (err) {
    if (err instanceof TypeError) return "notText" as const; // not UTF-8
    if (err instanceof AgentError) {
      if (err.status === 404) return "notFound" as const;
      if (err.status === 413 || err.status === 400) return "notText" as const;
    }
    console.error("open file failed", id, path, err);
    return "failed" as const;
  }
}
