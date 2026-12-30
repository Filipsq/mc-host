// The players' chat (src/lib/lobby.ts): answers, tags and reactions.
import { beforeEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import webpush from "web-push";
import { db } from "@/lib/db";
import { lobbyPeople, postLobby, reactLobby, readLobby, removeLobbyMessage, setChatName, unseenPings } from "@/lib/lobby";
import { MIN, SEC, settled, start, wait } from "./chat";

let pushes: { to: string; title: string; body: string; url: string }[] = [];
mock.method(webpush, "sendNotification", async (sub: { endpoint: string }, payload: string) => {
  pushes.push({ to: sub.endpoint, ...JSON.parse(payload) });
});

let people = 0;
/** Someone with a nickname and notifications on, whose chat window is closed until they `look`. */
async function player(name: string) {
  const user = await db.user.create({ data: { email: `lobby${++people}@site.test`, locale: "pl" } });
  assert.ok((await setChatName(user.id, false, name)).ok);
  await db.pushSubscription.create({ data: { userId: user.id, endpoint: `https://push.test/${user.id}`, p256dh: "x", auth: "x" } });
  let cursor: string | undefined;
  return {
    id: user.id,
    pushes: () => pushes.filter((p) => p.to.endsWith(user.id)),
    /** Loads the chat, then polls it like LobbyChat.tsx. */
    async look() {
      const state = await readLobby(user.id, false, "pl", cursor ? new Date(cursor) : undefined);
      cursor = state.cursor;
      await settled();
      return state;
    },
    async say(text: string, replyToId?: string) {
      const r = await postLobby(user.id, false, text, "pl", { replyToId });
      await settled();
      return r;
    },
    async post(text: string, replyToId?: string) {
      const r = await this.say(text, replyToId);
      assert.ok(r.ok, JSON.stringify(r));
      return r.message;
    },
    react: (id: string, emoji: string | null) => reactLobby(user.id, false, id, emoji),
  };
}

async function open() {
  process.env.VAPID_PUBLIC_KEY = process.env.VAPID_PRIVATE_KEY = "test";
  pushes = [];
  await start();
}

describe("the players' chat: answers and tags", () => {
  beforeEach(open);

  test("an answer quotes the message and tells its author", async () => {
    const [ola, jan] = [await player("Ola"), await player("Jan_K")];
    const first = await ola.post("Kto gra w RLCraft?");
    await wait(MIN);
    const answer = await jan.post("Ja!", first.id);
    assert.deepEqual(answer.reply, { id: first.id, author: "Ola", text: "Kto gra w RLCraft?" });
    assert.equal(await unseenPings(ola.id), 1);
    assert.deepEqual(ola.pushes().map((p) => [p.title, p.body, p.url]), [["Jan_K odpowiada Ci na czacie", "Ja!", "/dashboard/chat"]]);
    const seen = (await ola.look()).messages.at(-1)!;
    assert.equal(seen.forMe, true);
    assert.equal(seen.reply?.own, true);
    assert.equal(await unseenPings(ola.id), 0);
  });

  test("a tag tells the tagged person, whatever its capitals, and nobody else", async () => {
    const [ola, jan, ewa] = [await player("Ola"), await player("Jan_K"), await player("Ewa")];
    const m = await ola.post("@jan_k @nikt123 chodź, @Ola też");
    assert.deepEqual(m.tags, ["Jan_K"]);
    assert.equal(jan.pushes()[0].title, "Ola oznacza Cię na czacie");
    assert.deepEqual(await Promise.all([ola, jan, ewa].map((p) => unseenPings(p.id))), [0, 1, 0]);
  });

  test("answering and tagging the same person tells them once; answering oneself tells nobody", async () => {
    const [ola, jan] = [await player("Ola"), await player("Jan_K")];
    const first = await ola.post("Hej");
    await wait(MIN);
    await jan.post("@Ola cześć", first.id);
    assert.equal(await unseenPings(ola.id), 1);
    await wait(5 * SEC);
    await ola.post("To ja", first.id);
    assert.equal(ola.pushes().length, 1);
    assert.equal(await unseenPings(ola.id), 1);
  });

  test("no notification while they look at the chat, and one per five minutes from the same person", async () => {
    const [ola, jan] = [await player("Ola"), await player("Jan_K")];
    await jan.look();
    await ola.post("@Jan_K raz");
    assert.equal(jan.pushes().length, 0);
    await wait(MIN);
    await ola.post("@Jan_K dwa");
    await wait(MIN);
    await ola.post("@Jan_K trzy");
    assert.equal(jan.pushes().length, 1);
    await wait(5 * MIN);
    await ola.post("@Jan_K cztery");
    assert.equal(jan.pushes().length, 2);
  });

  test("a deleted message is gone from the quotes and can't be answered", async () => {
    const [ola, jan] = [await player("Ola"), await player("Jan_K")];
    const first = await ola.post("Coś brzydkiego");
    await jan.post("Ej!", first.id);
    await removeLobbyMessage(first.id);
    const { messages } = await jan.look();
    assert.deepEqual(messages.map((m) => m.reply), [{ id: first.id, author: "", text: "", gone: true }]);
    await wait(5 * SEC);
    assert.deepEqual(await jan.say("Halo?", first.id), { ok: false, error: "replyGone" });
  });

  test("the list under @ has those who wrote, by the start of the nickname", async () => {
    const [ola, jan] = [await player("Ola"), await player("Jan_K")];
    await player("Janek"); // never wrote
    await jan.post("Hej");
    assert.deepEqual(await lobbyPeople(ola.id, "JA"), ["Jan_K"]);
    assert.deepEqual(await lobbyPeople(ola.id, "jan_"), ["Jan_K"]);
    assert.deepEqual(await lobbyPeople(ola.id, "ja_"), []);
    assert.deepEqual(await lobbyPeople(jan.id, "jan"), []);
    assert.deepEqual(await lobbyPeople(ola.id, "%"), []);
  });
});

describe("the players' chat: reactions", () => {
  beforeEach(open);

  test("one per person, changed and taken back, and open chats hear about it", async () => {
    const [ola, jan] = [await player("Ola"), await player("Jan_K")];
    const m = await ola.post("Mam elytrę!");
    await wait(MIN);
    await ola.look();
    await wait(MIN);
    assert.deepEqual((await ola.look()).messages, []);
    await jan.react(m.id, "👍");
    assert.deepEqual((await ola.look()).messages[0].reactions, [{ emoji: "👍", n: 1, by: ["Jan_K"] }]);
    await ola.react(m.id, "🔥");
    assert.deepEqual(await jan.react(m.id, "🔥"), { ok: true, reactions: [{ emoji: "🔥", n: 2, by: ["Jan_K", "Ola"], mine: true }] });
    assert.deepEqual(await jan.react(m.id, null), { ok: true, reactions: [{ emoji: "🔥", n: 1, by: ["Ola"] }] });
  });

  test("not from someone muted or without a nickname, nor with anything but the six emojis", async () => {
    const [ola, jan] = [await player("Ola"), await player("Jan_K")];
    const m = await ola.post("Hej");
    assert.equal((await jan.react(m.id, "💩")).ok, false);
    await db.user.update({ where: { id: jan.id }, data: { chatMutedUntil: new Date(Date.now() + MIN) } });
    assert.deepEqual(await jan.react(m.id, "👍"), { ok: false, error: "muted" });
    const guest = await db.user.create({ data: { email: "nonick@site.test" } });
    assert.deepEqual(await reactLobby(guest.id, false, m.id, "👍"), { ok: false, error: "noName" });
  });

  test("not under a deleted message", async () => {
    const [ola, jan] = [await player("Ola"), await player("Jan_K")];
    const m = await ola.post("Hej");
    await removeLobbyMessage(m.id);
    assert.deepEqual(await jan.react(m.id, "👍"), { ok: false, error: "gone" });
  });
});
