import "server-only";
import type { Metadata } from "next";
import type { Messages } from "@/i18n/messages";
import { getMessages } from "@/i18n/server";

/** A panel page's browser title; the panel's layout adds the server's name to it. */
export const panelTitle = (pick: (t: Messages) => string) => async (): Promise<Metadata> => ({ title: pick(await getMessages()) });
