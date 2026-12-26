import type { Plan } from "@prisma/client";
import { planById } from "./plans";

/**
 * Where a newly paid period starts. Extending the same plan adds to the end;
 * switching plans converts the days left into days of the new plan by price.
 * Used when a payment goes through and, before it, to tell the buyer the date.
 */
export function creditStart(server: { plan: Plan; paidUntil: Date | null }, newPlan: Plan, now: Date) {
  const remaining = server.paidUntil && server.plan !== "FREE" ? server.paidUntil.getTime() - now.getTime() : 0;
  if (remaining <= 0) return now;
  if (server.plan === newPlan) return server.paidUntil!;
  const ratio = planById(server.plan).price.PLN / planById(newPlan).price.PLN;
  return new Date(now.getTime() + remaining * ratio);
}
