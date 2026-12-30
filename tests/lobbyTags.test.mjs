// "@nick" in the players' chat (src/lib/lobbyTags.ts).
import "./support/setup.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";

const { completeTag, splitTags, taggedNames, typedTag } = await import("../src/lib/lobbyTags.ts");

test("finds tagged nicknames, each once, and at most five", () => {
  assert.deepEqual(taggedNames("Hej @Kopacz_123, gracie z @zosia? @ZOSIA!"), ["kopacz_123", "zosia"]);
  assert.deepEqual(taggedNames("(@Ola)\n@Jan."), ["ola", "jan"]);
  assert.equal(taggedNames("@aaa @bbb @ccc @ddd @eee @fff").length, 5);
});

test("leaves alone what isn't a nickname", () => {
  for (const text of ["a@bcd", "@@kopacz", "@ab", "@Kubański", "@abcdefghijklmnopq", "żart@kopacz"]) assert.deepEqual(taggedNames(text), [], text);
});

test("marks only people the message really tagged", () => {
  assert.deepEqual(splitTags("Hej @Zosia i @nikt!", ["zosia"]), [{ text: "Hej " }, { text: "@Zosia", tag: true }, { text: " i @nikt!" }]);
  assert.deepEqual(splitTags("@Zosia", ["Zosia"]), [{ text: "@Zosia", tag: true }]);
});

test("knows the nickname being typed at the cursor", () => {
  assert.equal(typedTag("hej @", 5), "");
  assert.equal(typedTag("hej @Kop i", 8), "Kop");
  assert.equal(typedTag("hej @Kop i", 10), null);
  assert.equal(typedTag("mail@Kop", 8), null);
});

test("finishes it and puts the cursor behind it", () => {
  assert.deepEqual(completeTag("hej @Ko co tam", 7, "Kopacz"), { text: "hej @Kopacz co tam", caret: 12 });
  assert.deepEqual(completeTag("@", 1, "Zosia"), { text: "@Zosia ", caret: 7 });
  assert.deepEqual(completeTag("@Kopacz", 3, "Kopacz"), { text: "@Kopacz ", caret: 8 });
});
