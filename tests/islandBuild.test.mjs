import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/setup.mjs";

const { KNOWN_PLUGINS, islandBuild } = await import("../src/lib/plugins.ts");
const level = KNOWN_PLUGINS.level.id;

test("an island add-on not out for a patch runs in its family's build, others are skipped", () => {
  assert.equal(islandBuild(level, ["26.3", "26.4", "26.4.1"], "26.4.1"), null);
  assert.equal(islandBuild(level, ["26.3", "26.4"], "26.4.1"), "26.4");
  assert.equal(islandBuild(level, ["26.4", "26.4.1"], "26.4.2"), "26.4.1");
  assert.equal(islandBuild(level, ["26.4", "26.4.1"], "26.5"), "skipped");
  assert.equal(islandBuild(level, ["1.21", "1.21.10"], "1.21.11"), "skipped"); // 1.21.x isn't a family
  assert.equal(islandBuild(KNOWN_PLUGINS.worldedit.id, ["26.4"], "26.4.1"), "skipped"); // not one of ours
});
