import { test } from "node:test";
import assert from "node:assert/strict";
import { ulid, ULID_PATTERN } from "../src/ulid.js";
import { createEvent, validateEvent, compareEvents } from "../src/events.js";

test("ulid is well formed and monotonic within one millisecond", () => {
  const a = ulid(1700000000000);
  const b = ulid(1700000000000);
  assert.match(a, ULID_PATTERN);
  assert.ok(b > a);
});

test("createEvent builds a valid envelope", () => {
  const e = createEvent({ course: "demo", type: "item.answered", data: { item: "i1", concepts: ["c1"], correct: true, grade: "good" } });
  assert.deepEqual(validateEvent(e), []);
  assert.equal(e.v, 1);
});

test("validateEvent reports problems instead of throwing", () => {
  const problems = validateEvent({ v: 2, id: "x", time: "nope", course: "", type: "Bad", data: [], extra: 1 });
  assert.equal(problems.length, 7);
});

test("unknown event types are valid", () => {
  const e = createEvent({ course: "demo", type: "future.thing" });
  assert.deepEqual(validateEvent(e), []);
});

test("events order by time, then id", () => {
  const t = "2026-12-02T10:00:00.000Z";
  const a = { time: t, id: "01A" };
  const b = { time: t, id: "01B" };
  const c = { time: "2026-12-01T10:00:00.000Z", id: "01Z" };
  assert.deepEqual([b, a, c].sort(compareEvents), [c, a, b]);
});

test("known types must carry the fields the state is derived from; unknown types are opaque", () => {
  assert.throws(() => createEvent({ course: "demo", type: "item.answered", data: { correct: true } }), /data.item/);
  assert.throws(() => createEvent({ course: "demo", type: "item.answered", data: { item: "i", concepts: ["c"], correct: true, grade: "great" } }), /grade/);
  assert.ok(createEvent({ course: "demo", type: "item.answered", data: { item: "i", concepts: ["c"], correct: false, pretest: true } }), "pretest needs no grade");
  assert.ok(createEvent({ course: "demo", type: "future.thing", data: { anything: 1 } }));
});
