import "server-only";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { passedTwoFactor } from "@/lib/adminTwoFactor";

/**
 * The signed-in session, checked against the database: a session from before
 * the account's last password change (or of a deleted account) is treated as
 * signed out. The session cookie alone can't tell, so use this instead of
 * auth() wherever the dashboard needs the user.
 */
export async function getSession() {
  const session = await getHalfSession();
  if (!(await finished(session))) redirect("/2fa");
  return session;
}

/** For the /api routes: null (their "signed out" answer) where a page would ask for the code. */
export async function getApiSession() {
  const session = await getHalfSession();
  return (await finished(session)) ? session : null;
}

/** The same before the second step: only for the page that asks for the code. */
export async function getHalfSession() {
  const session = await auth();
  if (!session?.user?.id) return null;
  const user = await db.user.findUnique({ where: { id: session.user.id }, select: { passwordChangedAt: true, deletedAt: true, admin: true, totpEnabledAt: true } });
  if (!user || user.deletedAt) return null;
  if (user.passwordChangedAt && (session.signedInAt ?? 0) < user.passwordChangedAt.getTime()) return null;
  return { ...session, needsCode: !user.admin && !!user.totpEnabledAt };
}

/** Whether the sign-in is complete. Admins need the second step only for their powers (src/lib/admin.ts). */
const finished = async (session: Awaited<ReturnType<typeof getHalfSession>>) =>
  !session?.needsCode || (await passedTwoFactor(session.user.id, "customer"));
