"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Play } from "lucide-react";
import { startByLinkAction } from "@/app/dashboard/servers/actions";
import type { Messages } from "@/i18n/messages";

export default function StartButton({ token, t }: { token: string; t: Messages["startLink"] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<keyof Messages["startLink"]["errors"]>();
  return (
    <div className="stack">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const res = await startByLinkAction(token).catch(() => ({ error: "failed" as const }));
            setError(res.error);
            router.refresh();
          })
        }
      >
        <Play size={18} aria-hidden /> {pending ? t.pending : t.start}
      </button>
      {error && <p className="error" role="alert">{t.errors[error]}</p>}
    </div>
  );
}
