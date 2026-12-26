"use client";

import { useTransition } from "react";
import { turnOffTwoFactorAdminAction } from "../../actions";
import type { Messages } from "@/i18n/messages";

/** For a customer who lost their phone and their backup codes. */
export default function TwoFactorOff({ userId, t }: { userId: string; t: Messages["twoFactor"] }) {
  const [pending, startTransition] = useTransition();
  return (
    <div>
      <button
        className="secondary"
        disabled={pending}
        onClick={() => {
          if (confirm(t.adminConfirm)) startTransition(() => turnOffTwoFactorAdminAction(userId));
        }}
      >
        {t.adminOff}
      </button>
    </div>
  );
}
