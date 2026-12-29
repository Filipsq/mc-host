import "server-only";
import { randomBytes } from "node:crypto";
import type { Server } from "@prisma/client";
import { siteUrl } from "./site";
import { db } from "./db";
import { adminWorking } from "./adminWork";
import { jobBlocks } from "./serverJob";

// The start link: friends open /start/<token> and turn the server on without an
// account, e.g. Terraria, which doesn't wake up on its own when someone joins.
// The link can only start the server; stopping and the rest stay in the panel.

export const newStartToken = () => randomBytes(9).toString("base64url");
export const startUrl = (token: string) => `${siteUrl()}/start/${token}`;

export const serverByStartToken = (token: string) =>
  /^[\w-]{8,24}$/.test(token) ? db.server.findUnique({ where: { startToken: token } }) : null;

/** Whether the link may start it now: paid, not being deleted, changed or worked on. */
export const canStartByLink = (s: Server) =>
  s.status !== "SUSPENDED" && s.status !== "AWAITING_PAYMENT" && !s.deleteAt && !jobBlocks(s.id) && !adminWorking(s);
