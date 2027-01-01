// The daily email limit (src/lib/mailBudget.ts): what waits when few emails are left, and what never does.
import { beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/db";
import { sendComebackReminders } from "@/lib/comeback";
import { sendVerifyMail } from "@/lib/emailVerify";
import { countMail, FREE_DAILY, mailCounts, mailRoom, mailsLeft } from "@/lib/mailBudget";
import { admin, customer, HOUR, mails, mailService, MIN, start, wait } from "./chat";

const DAY = 24 * HOUR;

/** `n` emails of no particular kind went out today. */
const sent = (n: number) => Promise.all(Array.from({ length: n }, () => countMail("plan", true)));

/** `n` owners whose servers nobody has played on for 4 days. */
async function idleOwners(n: number) {
  for (let i = 0; i < n; i++) {
    const owner = await db.user.create({ data: { email: `idle${i}@site.test` } });
    await db.server.create({
      data: { ownerId: owner.id, name: `s${i}`, subdomain: `idle${i}`, port: 31000 + i, edition: "JAVA", version: "LATEST", plan: "FREE", memoryMb: 2048, status: "STOPPED", lastPlayedAt: new Date(Date.now() - 4 * DAY) },
    });
  }
}

describe("the daily email limit", () => {
  beforeEach(() => start());

  test("emails are counted by kind, refused ones apart", async () => {
    const c = await customer();
    const user = await db.user.findUniqueOrThrow({ where: { id: c.id } });
    await sendVerifyMail(user);
    mailService.down = true;
    await assert.rejects(sendVerifyMail(user), /Brevo answered 500/);
    assert.deepEqual(await mailCounts(1), [{ day: new Date().toISOString().slice(0, 10), kind: "verify", sent: 1, failed: 1 }]);
  });

  test("reminders stop while there's still room, the confirmation link never does", async () => {
    await idleOwners(5);
    await sent(FREE_DAILY - 153);
    assert.equal(await sendComebackReminders(new Date(), []), 3);
    assert.equal(await mailRoom("comeback"), false);
    assert.equal(await mailRoom("adminChat"), true);
    await sent(FREE_DAILY);
    assert.deepEqual(await mailsLeft(), { free: true, left: 0, sentToday: 2 * FREE_DAILY - 150 });
    const before = mails.length;
    await sendVerifyMail({ id: admin.id, email: admin.email, locale: "pl" });
    assert.equal(mails.length, before + 1);
    // The next day the two left out get theirs.
    await wait(DAY);
    assert.equal(await sendComebackReminders(new Date(), []), 2);
  });

  test("what Brevo says is left counts too, and a refusal to say isn't a stop", async () => {
    mailService.left = 120;
    assert.equal(await mailRoom("comeback"), false);
    assert.equal(await mailRoom("adminChat"), true);
    mailService.down = true;
    await wait(6 * MIN);
    assert.equal(await mailRoom("comeback"), true);
  });

  test("an admin without phone notifications still gets the chat's emails when few are left", async () => {
    await sent(FREE_DAILY - 50);
    const c = await customer();
    await c.user.send("Serwer nie wstaje");
    await wait(MIN);
    assert.equal(c.adminMails().length, 1);
  });
});
