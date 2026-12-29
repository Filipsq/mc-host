import assert from "node:assert/strict";
import { test } from "node:test";
import { endOfPolishDay, idleDays, idleDeletionDate, idleSince, logLineTime, newerVisit, summaryTimes } from "../src/lib/idle.ts";

const at = (s) => new Date(s);
const inPoland = (d) => d.toLocaleString("sv-SE", { timeZone: "Europe/Warsaw" });

test("a server goes at the end of the day in Poland, also when the clocks change", () => {
  for (const [moment, end] of [
    ["2026-12-31T17:40:00Z", "2026-12-31 23:59:59"],
    ["2026-12-31T22:59:59Z", "2026-12-31 23:59:59"], // 23:59:59 in Poland
    ["2026-12-31T23:00:00Z", "2027-01-01 23:59:59"], // midnight in Poland, still the old year in UTC
    ["2027-07-01T21:30:00Z", "2027-07-01 23:59:59"],
    ["2027-07-01T22:30:00Z", "2027-07-02 23:59:59"],
    ["2027-03-27T12:00:00Z", "2027-03-27 23:59:59"], // the day before summer time
    ["2027-03-28T12:00:00Z", "2027-03-28 23:59:59"],
    ["2027-10-30T12:00:00Z", "2027-10-30 23:59:59"], // the day before winter time
    ["2027-10-31T12:00:00Z", "2027-10-31 23:59:59"],
  ])
    assert.equal(inPoland(endOfPolishDay(at(moment))), end, moment);
});

test("30 days after the last visit, and 3 whole days after the owner was told", () => {
  const lastPlayedAt = at("2026-12-01T18:00:00Z");
  const told = (deletionWarnedAt) => inPoland(idleDeletionDate({ lastPlayedAt, deletionWarnedAt }));
  assert.equal(told(at("2026-12-28T18:00:00Z")), "2026-12-31 23:59:59");
  // Told late (the machine was down, or the email didn't go out): still 3 days.
  assert.equal(told(at("2027-01-05T10:00:00Z")), "2027-01-08 23:59:59");
  // Not told yet: counted from now.
  assert.equal(inPoland(idleDeletionDate({ lastPlayedAt, deletionWarnedAt: null }, at("2027-01-10T10:00:00Z"))), "2027-01-13 23:59:59");
});

test("owners are told after 27 days", () => {
  assert.equal(idleSince(at("2026-12-28T18:00:00Z")).toISOString(), "2026-12-01T18:00:00.000Z");
  assert.equal(idleDays({ lastPlayedAt: at("2026-12-01T18:00:00Z") }, at("2026-12-28T18:04:00Z")), 27);
  assert.equal(idleDays({ lastPlayedAt: at("2026-10-01T18:00:00Z") }, at("2026-12-30T18:04:00Z")), 90);
});

const server = { lastPlayedAt: at("2026-12-01T18:00:00Z") };
const now = at("2026-12-31T12:00:00Z");
const visit = (...times) => newerVisit(server, times, now)?.toISOString() ?? null;

test("a three-minute visit after the warning counts, though the month's summary doesn't tell it", () => {
  // Played for 40 minutes on 1 December (the record and the busiest day) and for 3 on 30 December.
  const december = { month: "2026-12", activeMinutes: 43, peakAt: at("2026-12-01T17:20:00Z").getTime() / 1000, busiestDay: "2026-12-01" };
  assert.equal(visit(...summaryTimes(december)), null);
  const startedAt = Date.parse("2026-12-30T19:02:11.123456789Z"); // as Docker writes it
  assert.equal(visit(...summaryTimes(december), startedAt), "2026-12-30T19:02:11.123Z");
});

test("a month with nobody on tells nothing; one with players tells at least its start", () => {
  assert.deepEqual(summaryTimes({ month: "2026-12", activeMinutes: 0 }), []);
  assert.equal(visit(...summaryTimes({ month: "2026-12", activeMinutes: 1 })), null);
  assert.equal(newerVisit({ lastPlayedAt: at("2026-11-20T10:00:00Z") }, summaryTimes({ month: "2026-12", activeMinutes: 1 }), now)?.toISOString(), "2026-12-01T00:00:00.000Z");
  assert.equal(visit(...summaryTimes({ month: "2026-12", activeMinutes: 9, busiestDay: "2026-12-20" })), "2026-12-20T00:00:00.000Z");
});

test("a player turned away by a full machine is found in the agent's log, in UTC", () => {
  assert.equal(visit(logLineTime("2026/12/30 19:28:50 router: no room to wake cmabc123")), "2026-12-30T19:28:50.000Z");
  assert.equal(visit(logLineTime("2026/12/30 19:28:50 bedrock waker: woke cmabc123 for 1.2.3.4:5")), "2026-12-30T19:28:50.000Z");
  for (const line of [undefined, "", "router: no room to wake cmabc123", "2026-12-30 19:28:50 something"]) assert.ok(Number.isNaN(logLineTime(line)), String(line));
});

test("nothing known, an old visit and a container never started aren't visits", () => {
  assert.equal(visit(), null);
  assert.equal(visit(NaN, 0), null);
  assert.equal(visit(Date.parse("0001-01-01T00:00:00Z")), null);
  assert.equal(visit(server.lastPlayedAt.getTime()), null);
  assert.equal(visit(Date.parse("2026-11-30T10:00:00Z")), null);
});

test("a machine whose clock runs ahead can't put a visit in the future", () => {
  assert.equal(visit(Date.parse("2027-01-15T00:00:00Z")), now.toISOString());
});
