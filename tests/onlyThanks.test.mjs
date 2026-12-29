import { test } from "node:test";
import assert from "node:assert/strict";
import { onlyThanks } from "../src/lib/onlyThanks.ts";

test("thanks need no answer", () => {
  for (const text of ["dzięki", "Dzięki!", "dzieki wielkie :)", "Ok, dziękuję bardzo za pomoc ❤️", "super dzięki, już działa", "thx", "Thank you so much!", "thanks, it works now", "👍", "❤️❤️"]) {
    assert.equal(onlyThanks(text), true, text);
  }
});

test("anything else may need one", () => {
  for (const text of ["", "ok", "tak", "super", "nie", "nie działa", "dzięki, ale dalej nie działa", "dzięki, a jak dodać mody", "dzięki?", "dzięki, już działa?", "już działa", "???", "...", "😡", "nie dziękuję", "thanks but no"]) {
    assert.equal(onlyThanks(text), false, text);
  }
});
