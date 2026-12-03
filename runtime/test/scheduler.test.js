import { test } from "node:test";
import assert from "node:assert/strict";
import { review, retrievability } from "../src/fsrs.js";
import { createEvent } from "../src/events.js";
import { deriveState } from "../src/state.js";
import { selectItem } from "../src/select-item.js";

const DAY = 86400000;
const T0 = Date.parse("2026-12-01T08:00:00Z");

test("good answers grow the interval, a lapse shrinks it", () => {
  let card = review(null, "good", T0);
  const first = card.due - T0;
  card = review(card, "good", card.due);
  const second = card.due - card.lastReview;
  assert.ok(second > first);
  const lapsed = review(card, "again", card.due);
  assert.equal(lapsed.due - lapsed.lastReview, DAY);
  assert.ok(lapsed.stability < card.stability);
});

test("retrievability is 0.9 after one stability interval", () => {
  assert.ok(Math.abs(retrievability(10, 10) - 0.9) < 1e-9);
});

const content = {
  concepts: [{ id: "c1", replaces: ["old-c1"] }, { id: "c2" }],
  items: [
    { id: "i1", concepts: ["c1"], context: "chat", taskType: "prediction" },
    { id: "i2", concepts: ["c1"], context: "translation", taskType: "transfer" },
    { id: "i3", concepts: ["c1"], context: "code", taskType: "diagnosis", options: [{ misconception: "fv1" }] },
  ],
};

// Test events carry the fields the schema requires; defaults keep the fixtures short.
function at(time, type, data) {
  if (type === "item.answered") data = { item: "t", concepts: ["c1"], correct: data.grade ? data.grade !== "again" : false, ...data };
  return createEvent({ course: "demo", type, data, now: new Date(time) });
}

test("state is derived from events, renamed concepts keep their history, removed ones are ignored", () => {
  const events = [
    at(T0, "block.opened", { chapter: "k1", block: "b2" }),
    at(T0 + 1000, "item.answered", { item: "i1", concepts: ["old-c1"], context: "chat", taskType: "prediction", grade: "good", correct: true }),
    at(T0 + 2000, "item.answered", { item: "x", concepts: ["gone"], grade: "good" }),
  ];
  const state = deriveState(events, content, T0 + 30 * DAY);
  assert.deepEqual(state.bookmark, { chapter: "k1", block: "b2" });
  assert.ok(state.units.has("c1"));
  assert.ok(!state.units.has("gone"));
  assert.deepEqual(state.due, ["c1"]);
});

test("pretest answers do not count for the schedule", () => {
  const events = [at(T0, "item.answered", { concepts: ["c1"], grade: "again", pretest: true })];
  assert.equal(deriveState(events, content, T0).units.size, 0);
});

test("a confident error brings the concept back the next day", () => {
  const events = [
    at(T0, "item.answered", { concepts: ["c1"], grade: "good", correct: true }),
    at(T0 + 5 * DAY, "item.answered", { concepts: ["c1"], grade: "again", correct: false, confidence: "sure" }),
    at(T0 + 6 * DAY, "item.answered", { concepts: ["c1"], grade: "good", correct: true }),
  ];
  const u = deriveState(events, content, T0 + 6 * DAY).units.get("c1");
  assert.ok(u.rechecks.includes(T0 + 12 * DAY), "the one-week recheck stays scheduled");
  assert.ok(u.due <= T0 + 12 * DAY);
});

test("many chat questions pull a concept forward", () => {
  const events = [
    at(T0, "item.answered", { concepts: ["c1"], grade: "easy", correct: true }),
    ...[1, 2, 3].map((n) => at(T0 + n * 60000, "chat.message", { role: "user", concepts: ["c1"], text: "?" })),
  ];
  const u = deriveState(events, content, T0).units.get("c1");
  assert.equal(u.due, T0 + 3 * 60000 + DAY);
});

test("item selection avoids recent contexts and repeats", () => {
  const unitState = { history: [{ item: "i1", context: "chat", taskType: "prediction" }], card: { stability: 1 }, misconceptions: {} };
  const pick = selectItem("c1", unitState, content, { random: () => 0 });
  assert.notEqual(pick.id, "i1");
  assert.notEqual(pick.context, "chat");
});

test("item selection targets a recurring misconception", () => {
  const unitState = { history: [], card: { stability: 1 }, misconceptions: { fv1: 2 } };
  assert.equal(selectItem("c1", unitState, content, { random: () => 0 }).id, "i3");
});

test("a voided answer is ignored when deriving state", () => {
  const wrong = at(T0, "item.answered", { concepts: ["c1"], grade: "again", correct: false });
  const events = [wrong, at(T0 + 1000, "event.voided", { target: wrong.id, reason: "mis-tap" })];
  assert.equal(deriveState(events, content, T0).units.size, 0);
});

test("bridge answers run on their own track", () => {
  const events = [at(T0, "item.answered", { concepts: ["c1"], taskType: "bridge", grade: "again", correct: false })];
  const state = deriveState(events, content, T0);
  assert.ok(state.units.has("bridge:c1"));
  assert.ok(!state.units.has("c1"));
});

test("many answers in one lesson never stack up stability; growth needs spacing", () => {
  let card = null;
  for (const [i, g] of ["easy", "easy", "good", "easy", "good", "good"].entries()) card = review(card, g, T0 + i * 60000);
  assert.ok(card.stability <= 15.7, `same-day answers kept stability at most where it started (${card.stability})`);
  let failed = review(card, "again", T0 + 10 * 60000);
  assert.ok(failed.stability < card.stability, "a failure the same day still lowers it");
  const later = review(card, "good", T0 + 10 * DAY);
  assert.ok(later.stability > card.stability, "a spaced review grows it");
});

test("same day means the same calendar day, not 24 hours", async () => {
  const { sameDay } = await import("../src/fsrs.js");
  const evening = new Date(2026, 11, 2, 22, 0).getTime();
  assert.ok(sameDay(evening, new Date(2026, 11, 2, 23, 59).getTime()));
  assert.ok(!sameDay(evening, new Date(2026, 11, 3, 0, 30).getTime()), "after midnight is the next day");
  assert.ok(!sameDay(new Date(2026, 11, 2, 8, 0).getTime(), new Date(2026, 11, 3, 7, 0).getTime()), "23 hours later on the next date");
});
