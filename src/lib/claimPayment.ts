import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "./db";

/**
 * Marks a payment the provider confirmed as paid. True only for the first call,
 * so whatever it bought is given once. A checkout we already gave up on counts
 * too: a transfer can be confirmed after more than a day (EXPIRED) or after a
 * first refusal (FAILED), and the money has been taken either way.
 */
export async function claimPayment(id: string, now: Date, tx: Prisma.TransactionClient = db) {
  const { count } = await tx.payment.updateMany({
    where: { id, status: { in: ["PENDING", "EXPIRED", "FAILED"] } },
    data: { status: "PAID", paidAt: now },
  });
  return count > 0;
}
