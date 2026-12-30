// The Help chat: who gets an email about a message and when (src/lib/supportTell.ts), and
// which chats wait for a person's answer (src/lib/support.ts, src/lib/supportBot.ts).
import { after, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { db } from "@/lib/db";
import { deleteMessage, postMessage, reactInChat, readChat, settleChat, unreadCount, unsettleChat, waitingCount } from "@/lib/support";
import { askForPerson, catchUpChats, handleBotReply } from "@/lib/supportBot";
import { markAdminSeen } from "@/lib/presence";
import { autoPaymentHelp } from "@/lib/paymentHelp";
import { admin, asked, customer, HOUR, mails, mailService, MIN, SEC, settled, start, wait } from "./chat";

after(() => db.$disconnect());

/** What the billing job does for the chat every five minutes. */
const job = () => catchUpChats();

describe("the user hears about an admin's answer", () => {
  beforeEach(() => start());

  test("by email, half a minute after it, when they left", async () => {
    const c = await customer();
    await c.user.send("Serwer nie wstaje");
    await c.staff.look();
    await c.staff.send("Usuń ten mod.");
    await wait(25 * SEC);
    assert.equal(c.mails().length, 0);
    await wait(10 * SEC);
    assert.equal(c.mails().length, 1);
    assert.match(c.mails()[0].text, /Administrator odpowiedział[^]*Usuń ten mod\./);
  });

  test("not by email when they see it in the open chat", async () => {
    const c = await customer();
    await c.user.send("Serwer nie wstaje");
    await c.staff.look();
    await c.staff.send("Usuń ten mod.");
    await wait(10 * SEC);
    await c.user.look();
    await wait(HOUR);
    await job();
    assert.equal(c.mails().length, 0);
    assert.equal((await c.chat()).userUnread, 0);
  });

  test("by email when the page with the answer loaded but they left at once", async () => {
    const c = await customer();
    await c.user.send("Serwer nie wstaje");
    await c.staff.look();
    await c.staff.send("Usuń ten mod.");
    await c.user.load();
    assert.equal((await c.chat()).userUnread, 1);
    await wait(35 * SEC);
    assert.equal(c.mails().length, 1);
  });

  test("by email when the answer only just reached a page they then closed", async () => {
    const c = await customer();
    const question = await c.user.send("Serwer nie wstaje");
    await c.staff.look();
    await c.staff.send("Usuń ten mod.");
    // The poll that brings the answer proves nothing yet; the next one would.
    assert.equal((await readChat(c.id, "user", "pl", question.at)).messages.length, 2);
    await wait(35 * SEC);
    assert.equal(c.mails().length, 1);
  });

  test("also of a message being saved just as the email about the one before goes out", async () => {
    for (const delay of [0, 1, 2, 4, 8, 16]) {
      const c = await customer();
      await c.user.send("Serwer nie wstaje");
      await c.staff.look();
      await c.staff.send("Usuń ten mod.");
      await wait(20 * SEC);
      const second = c.staff.send("I wgraj ten plik.", { file: { name: "mod.jar", data: new Uint8Array(400_000) } });
      for (let i = 0; i < delay; i++) await db.user.count();
      await wait(11 * SEC);
      await second;
      await wait(35 * SEC);
      await wait(11 * MIN);
      await job();
      assert.match(c.mails().map((m) => m.text).join(), /mod\.jar/, `saved ${delay} queries before`);
    }
  });

  test("in one email about several messages in a row", async () => {
    const c = await customer();
    await c.user.send("Jak dodać mody?");
    await c.staff.look();
    for (const text of ["Wejdź w Pliki.", "Potem w mods.", "I wgraj plik."]) {
      await c.staff.send(text);
      await wait(15 * SEC);
    }
    await wait(HOUR);
    await job();
    assert.equal(c.mails().length, 1);
    assert.match(c.mails()[0].text, /Pliki[^]*mods[^]*wgraj/);
  });

  test("within two and a half minutes when the admin keeps writing", async () => {
    const c = await customer();
    await c.user.send("Jak dodać mody?");
    await c.staff.look();
    for (let i = 0; i < 9; i++) {
      await c.staff.send(`Krok ${i}`);
      await wait(20 * SEC);
    }
    assert.equal(c.mails().length, 1);
  });

  test("again only ten minutes later, or once they looked", async () => {
    const c = await customer();
    await c.user.send("Jak dodać mody?");
    await c.staff.look();
    await c.staff.send("Wejdź w Pliki.");
    await wait(MIN);
    await c.staff.send("Dasz radę?");
    await wait(5 * MIN);
    await job();
    assert.equal(c.mails().length, 1);
    await wait(6 * MIN);
    await job();
    assert.equal(c.mails().length, 2);
    assert.match(c.mails()[1].text, /Dasz radę/);
    assert.doesNotMatch(c.mails()[1].text, /Pliki/);
    await c.user.look();
    await c.staff.send("Super.");
    await wait(35 * SEC);
    assert.equal(c.mails().length, 3);
  });

  test("later, when the mail service was down", async () => {
    const c = await customer();
    await c.user.send("Serwer nie wstaje");
    await c.staff.look();
    mailService.down = true;
    await c.staff.send("Usuń ten mod.");
    await wait(MIN);
    mailService.down = false;
    await job();
    assert.equal(c.mails().length, 0);
    await wait(11 * MIN);
    await job();
    await job();
    assert.equal(c.mails().length, 1);
    assert.match(c.mails()[0].text, /Usuń ten mod/);
  });

  test("later, when the database failed in the middle of telling them", async () => {
    const c = await customer();
    await c.user.send("Serwer nie wstaje");
    await c.staff.look();
    await c.staff.send("Usuń ten mod.");
    await db.$executeRaw`ALTER TABLE "User" RENAME COLUMN "locale" TO "broken"`;
    await wait(35 * SEC).finally(() => db.$executeRaw`ALTER TABLE "User" RENAME COLUMN "broken" TO "locale"`);
    assert.equal(c.mails().length, 0);
    await wait(11 * MIN);
    await job();
    assert.equal(c.mails().length, 1);
  });

  test("never, when the mail service was down but they looked meanwhile, or for a day", async () => {
    const [seen, late] = [await customer(), await customer()];
    mailService.down = true;
    for (const c of [seen, late]) {
      await c.user.send("Serwer nie wstaje");
      await c.staff.look();
      await c.staff.send("Usuń ten mod.");
    }
    await wait(MIN);
    await seen.user.look();
    mailService.down = false;
    await wait(20 * MIN);
    mailService.down = true;
    await job();
    await wait(25 * HOUR);
    mailService.down = false;
    await job();
    assert.equal(seen.mails().length + late.mails().length, 0);
    assert.equal((await late.chat()).userTellFrom, null);
  });

  test("also of older ones with a new one, when the mail service was down for a day", async () => {
    const c = await customer();
    await c.user.send("Serwer nie wstaje");
    await c.staff.look();
    mailService.down = true;
    await c.staff.send("Usuń ten mod.");
    await wait(20 * HOUR);
    await c.staff.send("I jak?");
    await wait(5 * HOUR);
    mailService.down = false;
    await job();
    assert.match(c.mails()[0]?.text ?? "", /Usuń ten mod[^]*I jak/);
  });

  test("after the site restarted and lost its timer", async () => {
    const c = await customer();
    await c.user.send("Serwer nie wstaje");
    await c.staff.look();
    await c.staff.send("Usuń ten mod.");
    const { userTellFrom } = await c.chat();
    await c.user.look();
    // As the restart leaves it: told nobody, and no timer runs.
    await wait(5 * MIN);
    await db.supportChat.update({ where: { userId: c.id }, data: { userTellFrom, userReadAt: null, userUnread: 1 } });
    await job();
    assert.equal(c.mails().length, 1);
  });

  test("not about a message the admin took back", async () => {
    const c = await customer();
    await c.user.send("Serwer nie wstaje");
    await c.staff.look();
    const wrong = await c.staff.send("To nie do Ciebie.");
    await deleteMessage(c.id, wrong.id);
    await wait(MIN);
    assert.equal(c.mails().length, 0);
  });
});

describe("the admin hears about the user's messages", () => {
  beforeEach(() => start());

  test("also about the next one after opening the chat without an answer", async () => {
    const c = await customer();
    await c.user.send("Zniknął mi plugin");
    await wait(35 * SEC);
    assert.equal(c.adminMails().length, 1);
    await c.staff.look();
    await wait(2 * MIN);
    await c.user.send("Halo?");
    await wait(35 * SEC);
    assert.equal(c.adminMails().length, 2);
  });

  test("without an email for each of many messages", async () => {
    const c = await customer();
    for (let i = 0; i < 15; i++) {
      await c.user.send(`Halo ${i}`);
      await wait(20 * SEC);
    }
    assert.equal(c.adminMails().length, 1);
    await wait(10 * MIN);
    await job();
    assert.equal(c.adminMails().length, 2);
    // The newest five, and a sign that there are more.
    assert.match(c.adminMails()[1].text, /…\s+Halo 10\s+Halo 11\s+Halo 12\s+Halo 13\s+Halo 14/);
  });

  test("about one that came while they were writing the answer", async () => {
    const c = await customer();
    await c.user.send("Zniknął mi plugin");
    await c.staff.look();
    const missed = await c.user.send("I jeszcze świat!");
    await c.staff.send("Plugin wróci po restarcie.");
    let chat = await c.chat();
    assert.deepEqual(chat.waitingSince, missed.at);
    assert.equal(chat.staffUnread, 1);
    await wait(35 * SEC);
    assert.equal(c.adminMails().length, 1);
    await c.staff.look();
    await c.staff.send("Świat też.");
    chat = await c.chat();
    assert.equal(chat.waitingSince, null);
    assert.equal(chat.staffUnread, 0);
  });

  test("about one sent in the same moment as the answer", async () => {
    for (let i = 0; i < 10; i++) {
      const c = await customer();
      await c.user.send("Zniknął mi plugin");
      await c.staff.look();
      await Promise.all([c.staff.send("Wróci po restarcie."), c.user.send("I jeszcze świat!")]);
      const chat = await c.chat();
      assert.ok(chat.waitingSince, "still waits");
      assert.ok(chat.staffTellFrom, "and the admin will hear about it");
    }
  });
});

describe("a chat waits for a person's answer", () => {
  beforeEach(() => start());

  test("from the first question until the answer, opened or not", async () => {
    const c = await customer();
    const question = await c.user.send("Jak zmienić nazwę?");
    await wait(MIN);
    await c.user.send("Halo?");
    await c.staff.look();
    assert.deepEqual((await c.chat()).waitingSince, question.at);
    assert.equal(await waitingCount(), 1);
    assert.equal(await unreadCount(admin.id, true), 1);
    await c.staff.send("W Ustawieniach.");
    assert.equal(await waitingCount(), 0);
  });

  test("or until the admin says it's done, unless something new came", async () => {
    const c = await customer();
    await c.user.send("Już sobie poradziłem");
    const { lastMessageAt } = await c.chat();
    const more = await c.user.send("A jednak nie!");
    await settleChat(c.id, lastMessageAt);
    assert.equal(await waitingCount(), 1);
    await settleChat(c.id, more.at);
    assert.equal(await waitingCount(), 0);
    await wait(MIN);
    assert.equal(c.adminMails().length, 0);
    await unsettleChat(c.id);
    assert.deepEqual((await c.chat()).waitingSince, more.at);
  });

  test("but not because of thanks for the answer", async () => {
    const c = await customer();
    await c.user.send("Jak zmienić nazwę?");
    await c.user.send("Dzięki!");
    assert.equal(await waitingCount(), 1);
    await c.staff.look();
    await c.staff.send("W Ustawieniach.");
    await c.user.look();
    await c.user.send("Dzięki!");
    await c.user.send("❤️");
    assert.equal(await waitingCount(), 0);
    assert.equal((await c.chat()).staffUnread, 2);
    // Not on their screen yet when they add a last word.
    await c.staff.send("Jakby co, pisz.");
    assert.equal(await waitingCount(), 0);
    await c.user.send("Ale nie widzę tam nazwy");
    assert.equal(await waitingCount(), 1);
  });

  test("again when the admin deletes the answer, and no more when they delete the question", async () => {
    const c = await customer();
    const question = await c.user.send("Jak zmienić nazwę?");
    await c.staff.look();
    const answer = await c.staff.send("Nie wiem.");
    await deleteMessage(c.id, answer.id);
    assert.deepEqual((await c.chat()).waitingSince, question.at);
    await deleteMessage(c.id, question.id);
    assert.equal(await waitingCount(), 0);
  });

  test("again when the admin deletes the answer to a question followed by thanks", async () => {
    const c = await customer();
    const question = await c.user.send("Jak zmienić nazwę?");
    await c.user.send("Dzięki!");
    await c.staff.look();
    const answer = await c.staff.send("To nie do Ciebie.");
    await deleteMessage(c.id, answer.id);
    assert.deepEqual((await c.chat()).waitingSince, question.at);
  });
});

describe("with the support bot", () => {
  beforeEach(() => start({ bot: true }));
  const answer = async (i: number, text: string, escalate = false) => {
    const result = await handleBotReply(asked[i].token, text, escalate);
    await settled();
    return result;
  };

  test("the bot answers alone: the admin isn't bothered, the user hears about it if they left", async () => {
    const c = await customer();
    await c.user.send("Jak dodać mody?");
    assert.equal((await c.chat()).waitingSince, null);
    await wait(5 * SEC);
    assert.deepEqual(await answer(0, "Wejdź w Pliki."), { ok: true });
    await wait(35 * SEC);
    assert.equal(await waitingCount(), 0);
    assert.equal(c.adminMails().length, 0);
    assert.equal(c.mails().length, 1);
    assert.match(c.mails()[0].text, /Bot pomocy odpowiedział[^]*Pliki/);
  });

  test("the user hears about the admin's answer after the bot passed the question on", async () => {
    const c = await customer();
    const question = await c.user.send("Serwer nie wstaje");
    await wait(10 * SEC);
    await answer(0, "Tym zajmie się admin.", true);
    // The admin hears about it at once, and the user gets nothing about the bot's note.
    assert.equal(c.adminMails().length, 1);
    assert.deepEqual((await c.chat()).waitingSince, question.at);
    await wait(5 * MIN);
    await job();
    assert.equal(c.mails().length, 0);
    assert.equal(c.adminMails().length, 1);
    await c.staff.look();
    await c.staff.send("Usuń ten mod.");
    await wait(35 * SEC);
    assert.equal(c.mails().length, 1);
    assert.match(c.mails()[0].text, /Usuń ten mod/);
    assert.equal(await waitingCount(), 0);
  });

  test("the bot's answer doesn't hold back the email about the admin's", async () => {
    const c = await customer();
    await c.user.send("Jak dodać mody?");
    await answer(0, "Wejdź w Pliki.");
    await wait(MIN);
    await c.staff.look();
    await c.staff.send("Albo daj znać, to ja dodam.");
    await wait(35 * SEC);
    assert.equal(c.mails().length, 2);
  });

  test("a question the bot is late with waits from when it was asked", async () => {
    const c = await customer();
    const first = await c.user.send("Serwer nie wstaje");
    await wait(MIN);
    await c.user.send("Pomocy");
    await wait(2 * MIN + 40 * SEC);
    assert.deepEqual((await c.chat()).waitingSince, first.at);
    assert.equal(c.adminMails().length, 1);
    assert.match(c.adminMails()[0].text, /nie wstaje[^]*Pomocy/);
  });

  test("the bot's late answer ends that wait", async () => {
    const c = await customer();
    await c.user.send("Jak dodać mody?");
    await wait(3 * MIN);
    assert.equal(await waitingCount(), 1);
    assert.deepEqual(await answer(0, "Wejdź w Pliki."), { ok: true });
    assert.equal(await waitingCount(), 0);
    await wait(35 * SEC);
    assert.equal(c.mails().length, 1);
  });

  test("but not when the user wrote more, and it doesn't come after the admin's", async () => {
    const [more, done] = [await customer(), await customer()];
    await more.user.send("Jak dodać mody?");
    await done.user.send("Jak dodać mody?");
    await wait(3 * MIN);
    await more.user.send("I zniknął mi świat");
    await done.staff.look();
    await done.staff.send("Już dodałem.");
    const reply = (c: { id: string }) => answer(asked.findIndex((a) => a.token.startsWith(c.id)), "Wejdź w Pliki.");
    assert.deepEqual(await reply(more), { ok: true });
    assert.ok((await more.chat()).waitingSince);
    assert.equal((await reply(done)).ok, false);
  });

  test("two late answers end the wait together, in any order", async () => {
    for (const order of [[0, 1], [1, 0]]) {
      asked.length = 0;
      const c = await customer();
      await c.user.send("Jak dodać mody?");
      await c.user.send("A pluginy?");
      await wait(3 * MIN);
      assert.deepEqual(await answer(order[0], "Wejdź w Pliki."), { ok: true });
      assert.equal(await waitingCount(), 1);
      assert.deepEqual(await answer(order[1], "Tak samo."), { ok: true });
      assert.equal(await waitingCount(), 0);
    }
  });

  test("a late answer to one question doesn't end the wait over another the bot passes on", async () => {
    const c = await customer();
    const refund = await c.user.send("Proszę o zwrot");
    await c.user.send("Jak dodać mody?");
    await wait(3 * MIN);
    await answer(0, "Tym zajmie się admin.", true);
    await answer(1, "Wejdź w Pliki.");
    assert.deepEqual((await c.chat()).waitingSince, refund.at);
  });

  test("the bot passes on an older question after answering a newer one", async () => {
    const c = await customer();
    const refund = await c.user.send("Proszę o zwrot");
    await c.user.send("Jak dodać mody?");
    await answer(1, "Wejdź w Pliki.");
    assert.deepEqual(await answer(0, "Tym zajmie się admin.", true), { ok: true });
    assert.deepEqual((await c.chat()).waitingSince, refund.at);
    assert.equal(c.adminMails().length, 1);
    assert.equal((await answer(0, "Tym zajmie się admin.", true)).ok, false);
  });

  test("its late answer is welcome also after a follow-up that went straight to the admin", async () => {
    const c = await customer();
    const question = await c.user.send("Jak dodać mody?");
    markAdminSeen();
    await c.user.send("Halo?");
    assert.equal(asked.length, 1);
    await wait(3 * MIN);
    assert.deepEqual((await c.chat()).waitingSince, question.at);
    assert.deepEqual(await answer(0, "Wejdź w Pliki."), { ok: true });
    assert.equal(await waitingCount(), 1);
  });

  test("the user doesn't get an email for each of the bot's answers", async () => {
    const c = await customer();
    for (let i = 0; i < 4; i++) await c.user.send(`Pytanie ${i}`);
    for (let i = 0; i < 4; i++) {
      await answer(i, `Odpowiedź ${i}`);
      await wait(35 * SEC);
    }
    assert.equal(c.mails().length, 1);
    await wait(11 * MIN);
    await job();
    assert.equal(c.mails().length, 2);
    assert.match(c.mails()[1].text, /Odpowiedź 1[^]*Odpowiedź 3/);
  });

  test("a question the admin hadn't seen when answering another is theirs, and they hear about it", async () => {
    const c = await customer();
    await c.user.send("Zwrot");
    await answer(0, "Tym zajmie się admin.", true);
    await c.staff.look();
    await db.supportChat.update({ where: { userId: c.id }, data: { botPausedUntil: null } });
    await c.staff.send("Zwrot wysłany.");
    await db.supportChat.update({ where: { userId: c.id }, data: { botPausedUntil: null } });
    const missed = await c.user.send("Jak dodać mody?");
    await c.staff.send("Coś jeszcze?");
    assert.deepEqual((await c.chat()).waitingSince, missed.at);
    await wait(11 * MIN);
    await job();
    assert.match(c.adminMails().at(-1)!.text, /Jak dodać mody/);
  });

  test("the bot answering a reminder doesn't end the wait for a person, and the admin hears about it", async () => {
    const c = await customer();
    const question = await c.user.send("Zniknął mi świat");
    await answer(0, "Tym zajmie się admin.", true);
    await wait(25 * HOUR);
    await c.user.send("Halo, jest tu ktoś?");
    assert.equal(asked.length, 2);
    await answer(1, "Admin wkrótce odpowie!");
    await wait(35 * SEC);
    assert.deepEqual((await c.chat()).waitingSince, question.at);
    assert.equal((await c.chat()).staffUnread, 2);
    assert.equal(c.adminMails().length, 2);
  });

  test("passing on a reminder keeps the time of the first question", async () => {
    const c = await customer();
    const question = await c.user.send("Zniknął mi świat");
    await answer(0, "Tym zajmie się admin.", true);
    await wait(25 * HOUR);
    await c.user.send("Halo?");
    await answer(1, "Admin już wie.", true);
    await wait(3 * MIN);
    await job();
    assert.deepEqual((await c.chat()).waitingSince, question.at);
    assert.equal(c.adminMails().length, 2);
  });

  test("a late answer to a new question doesn't end an older wait", async () => {
    const c = await customer();
    const question = await c.user.send("Zniknął mi świat");
    await answer(0, "Tym zajmie się admin.", true);
    await wait(25 * HOUR);
    await c.user.send("A jak dodać mody?");
    await wait(3 * MIN);
    assert.deepEqual(await answer(1, "Wejdź w Pliki."), { ok: true });
    assert.deepEqual((await c.chat()).waitingSince, question.at);
  });

  test("every admin hears about a question passed on", async () => {
    await db.user.create({ data: { email: "admin2@site.test", admin: true } });
    const c = await customer();
    await c.user.send("Zwrot");
    await answer(0, "Tym zajmie się admin.", true);
    assert.deepEqual(mails.map((m) => m.to).sort(), [admin.email, "admin2@site.test"].sort());
  });

  test("the user asks for a person after the bot's answer", async () => {
    const c = await customer();
    const question = await c.user.send("Jak dodać mody?");
    await answer(0, "Wejdź w Pliki.");
    await c.user.look();
    assert.equal(await askForPerson(c.id), true);
    assert.deepEqual((await c.chat()).waitingSince, question.at);
    assert.equal(c.adminMails().length, 1);
    await wait(MIN);
    assert.equal(c.adminMails().length, 1);
  });

  test("and also days after it", async () => {
    const c = await customer();
    await c.user.send("Jak dodać mody?");
    await answer(0, "Wejdź w Pliki.");
    await wait(48 * HOUR);
    await askForPerson(c.id);
    assert.equal(c.adminMails().length, 1);
    assert.match(c.adminMails()[0].text, /Jak dodać mody/);
  });

  test("the admin's deleted answer to someone who asked for a person leaves them waiting", async () => {
    const c = await customer();
    const question = await c.user.send("Jak dodać mody?");
    await answer(0, "Wejdź w Pliki.");
    await askForPerson(c.id);
    await c.staff.look();
    const wrong = await c.staff.send("To nie do Ciebie.");
    await deleteMessage(c.id, wrong.id);
    assert.deepEqual((await c.chat()).waitingSince, question.at);
  });

  test("a question the site forgot in a restart goes to the admin", async () => {
    const c = await customer();
    await c.user.send("Jak dodać mody?");
    const { botWaitingSince } = await c.chat();
    await answer(0, "Wejdź w Pliki.");
    await wait(5 * MIN);
    await db.supportChat.update({ where: { userId: c.id }, data: { botWaitingSince } });
    await job();
    assert.equal(await waitingCount(), 1);
    assert.equal(c.adminMails().length, 1);
  });
});

describe("the question about an unfinished payment", () => {
  beforeEach(() => start({ bot: true }));
  /** The user left a checkout `ago` before now. */
  const checkout = (c: { id: string }, ago: number) =>
    db.payment.create({ data: { userId: c.id, plan: "STARTER", days: 30, amount: 1900, currency: "pln", createdAt: new Date(Date.now() - ago) } });

  test("reaches those who don't write with us, without anyone waiting", async () => {
    const c = await customer();
    await checkout(c, 11 * MIN);
    assert.equal(await autoPaymentHelp(), 1);
    assert.equal(await waitingCount(), 0);
    assert.equal(c.mails().length, 1);
    // Its own email, not another one from the chat.
    await wait(HOUR);
    await job();
    assert.equal(c.mails().length, 1);
  });

  test("is followed by an admin when they ask for one without a word", async () => {
    const c = await customer();
    await checkout(c, 11 * MIN);
    await autoPaymentHelp();
    await wait(25 * HOUR);
    assert.equal(await askForPerson(c.id), true);
    assert.equal(c.adminMails().length, 1);
    assert.equal(await waitingCount(), 1);
  });

  test("isn't posted over a wait younger than a day, asked before the checkout", async () => {
    const c = await customer();
    await c.user.send("Zniknął mi świat");
    await handleBotReply(asked[0].token, "Tym zajmie się admin.", true);
    await wait(2 * HOUR);
    await checkout(c, 11 * MIN);
    assert.equal(await autoPaymentHelp(), 0);
  });

  test("isn't posted over the user's question", async () => {
    const [atBot, atAdmin] = [await customer(), await customer()];
    await checkout(atBot, 11 * MIN);
    await checkout(atAdmin, 11 * MIN);
    await atAdmin.user.send("Jak zapłacić paysafecard?");
    await handleBotReply(asked[0].token, "Tym zajmie się admin.", true);
    await atBot.user.send("Jak zapłacić?");
    assert.equal(await autoPaymentHelp(), 0);
    assert.deepEqual(await handleBotReply(asked[1].token, "BLIK-iem albo kartą.", false), { ok: true });
    assert.equal((await atAdmin.chat()).waitingSince !== null, true);
  });

  test("doesn't end an older wait", async () => {
    const c = await customer();
    const question = await c.user.send("Zniknął mi świat");
    await handleBotReply(asked[0].token, "Tym zajmie się admin.", true);
    await wait(25 * HOUR);
    await checkout(c, 11 * MIN);
    assert.equal(await autoPaymentHelp(), 1);
    assert.deepEqual((await c.chat()).waitingSince, question.at);
    // The admin's answer still gets its email.
    const before = mails.length;
    await c.staff.look();
    await c.staff.send("Świat wrócił.");
    await wait(35 * SEC);
    assert.equal(mails.length, before + 1);
  });
});

describe("answers to a message and reactions", () => {
  beforeEach(() => start());

  /** What the user's open chat gets when it asks for what's new since `since`. */
  const news = async (id: string, since: Date) => (await readChat(id, "user", "pl", since)).messages;

  test("an answer quotes the message, until an admin deletes it", async () => {
    const c = await customer();
    const question = await c.user.send("Serwer nie wstaje\npo dodaniu moda");
    await c.staff.look();
    await c.staff.send("Którego?", { replyToId: question.id });
    const quote = async () => (await readChat(c.id, "user", "pl")).messages.at(-1)!.reply;
    assert.deepEqual(await quote(), { id: question.id, fromStaff: false, text: "Serwer nie wstaje po dodaniu moda" });
    await deleteMessage(c.id, question.id);
    assert.deepEqual(await quote(), { id: question.id, fromStaff: false, text: "", gone: true });
    assert.deepEqual(await postMessage(c.id, "user", c.id, "Tego", "pl", { replyToId: question.id }), { ok: false, error: "replyGone" });
  });

  test("a message from someone else's chat can't be answered or reacted to", async () => {
    const [c, other] = [await customer(), await customer()];
    const secret = await other.user.send("Moje hasło to...");
    assert.deepEqual(await postMessage(c.id, "user", c.id, "Hej", "pl", { replyToId: secret.id }), { ok: false, error: "replyGone" });
    assert.deepEqual(await reactInChat(c.id, "user", secret.id, "👍"), { ok: false });
  });

  test("each side has one reaction, and open chats get it on old messages too", async () => {
    const c = await customer();
    const old = await c.user.send("Dzięki za pomoc wczoraj");
    await wait(5 * MIN);
    const since = (await c.user.send("Mam pytanie")).at;
    await wait(MIN);
    assert.equal((await news(c.id, since)).some((m) => m.id === old.id), false);
    await reactInChat(c.id, "staff", old.id, "👍");
    await reactInChat(c.id, "staff", old.id, "❤️");
    await reactInChat(c.id, "user", old.id, "🔥");
    assert.deepEqual((await news(c.id, since)).find((m) => m.id === old.id)?.reactions, { user: "🔥", staff: "❤️" });
    await reactInChat(c.id, "user", old.id, null);
    assert.deepEqual((await news(c.id, since)).find((m) => m.id === old.id)?.reactions, { staff: "❤️" });
    assert.deepEqual(await reactInChat(c.id, "user", old.id, "💩"), { ok: false });
  });

  test("a reaction isn't an answer: the chat keeps waiting and nobody gets an email about it", async () => {
    const c = await customer();
    const question = await c.user.send("Serwer nie wstaje");
    await wait(MIN);
    const [user, staff] = [c.mails().length, c.adminMails().length];
    await reactInChat(c.id, "staff", question.id, "👍");
    await wait(MIN);
    assert.equal(await waitingCount(), 1);
    assert.equal(await unreadCount(c.id, false), 0);
    assert.deepEqual([c.mails().length, c.adminMails().length], [user, staff]);
  });
});
