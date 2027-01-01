// The tests of both chats and the emails, on a test database (see README.md here).
import { spawnSync } from "node:child_process";
import { test } from "node:test";

const url = process.env.TEST_DATABASE_URL;
if (!url) {
  test("the chats", { skip: "they need a database in TEST_DATABASE_URL, see tests/README.md" });
} else {
  // They delete every user, so they only run on a database made for them.
  if (!new URL(url).pathname.endsWith("test")) throw new Error('The name of the database in TEST_DATABASE_URL must end in "test"');
  // The tests' own settings and nothing else: they must not reach real services. Prisma adds
  // what else is in .env, so the bot a developer may have there is switched off here.
  for (const name of Object.keys(process.env)) if (!/^(PATH|HOME|NODE_.*)$/.test(name)) delete process.env[name];
  Object.assign(process.env, { DATABASE_URL: url, NODE_ENV: "test", TZ: "UTC", SUPPORT_BOT: "" });
  const migrated = spawnSync("npx", ["prisma", "migrate", "deploy"], { encoding: "utf8" });
  if (migrated.status !== 0) throw new Error(migrated.stdout + migrated.stderr);
  await import("./support/setup.mjs");
  await import("./support/cases.ts");
  await import("./support/lobby.ts");
  await import("./support/mail.ts");
}
