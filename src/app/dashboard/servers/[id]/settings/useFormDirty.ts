"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useUnsaved } from "@/components/useUnsaved";

const contents = (form: HTMLFormElement) => JSON.stringify([...new FormData(form)].filter(([, value]) => typeof value === "string"));

/**
 * Whether a settings form differs from what the server has, asking before it's
 * left that way. `saved` is any value that changes once the form was saved.
 */
export function useFormDirty(saved: unknown, unsavedText: string) {
  const form = useRef<HTMLFormElement>(null);
  const start = useRef<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const check = useCallback(() => {
    if (form.current) setDirty(contents(form.current) !== start.current);
  }, []);
  useEffect(() => {
    if (form.current && (start.current === null || saved)) start.current = contents(form.current);
    check();
  }, [saved, check]);
  // Fields kept in state (the MOTD palette's buttons) change without an input event.
  useEffect(check);
  useUnsaved(dirty, unsavedText);
  return { form, dirty, check };
}
