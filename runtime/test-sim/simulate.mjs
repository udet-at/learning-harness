// Simulated learners: several personas work through a built artifact in a headless phone browser,
// with the clock moved forward day by day so the review schedule plays out. Checks for dead ends,
// errors and plausible scheduling, then prints a report.
//
//   python3 scripts/build.py examples/harness-test/content.json
//   node runtime/test-sim/simulate.mjs [--days 30] [--persona novice] [--content examples/harness-test/content.json]
//
// Needs Playwright with Chromium. No language model involved.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PERSONAS, seeded } from "./personas.mjs";
import { deriveState } from "../src/state.js";
import { getSimulation } from "../src/simulations/index.js";
import { evaluateCheck, stateSpace } from "../src/simulations/check.js";
import { getGenerator } from "../src/generators/index.js";
import { seededRandom } from "../src/random.js";

const args = process.argv.slice(2);
const arg = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const DAYS = Number(arg("days", 30));
const contentPath = resolve(arg("content", "examples/harness-test/content.json"));
const content = JSON.parse(readFileSync(contentPath, "utf8"));
const html = resolve(arg("html", `dist/${content.course.id}-${content.course.version}.html`));
const only = arg("persona", null);
// The misconception persona holds one firm misconception of the course (default: the harness test's).
const REVIEW_CAP = 15; // REVIEW_ROUND_MAX in src/ui/app.js
const MISCONCEPTION = arg("misconception", "gleiche-kraft");
PERSONAS.misconception.misconception = MISCONCEPTION;
// --shots <dir>: phone screenshots of every screen the novice sees on day 0, for the learner review.
const SHOTS = arg("shots", null);
const { chromium, devices } = createRequire(import.meta.url)("playwright");

const DAY = 86400000;
const START = Date.parse("2026-01-05T08:00:00Z");
const MAX_STEPS = 2000;
const plain = (s) => String(s).replace(/[*`_]/g, "").replace(/\s+/g, " ").trim();
const itemByPrompt = new Map(content.items.map((i) => [plain(i.prompt), i]));
const conceptMis = new Map(content.concepts.flatMap((c) => (c.misconceptions ?? []).map((m) => [m.id, c.id])));

// Every reachable state of an experiment, including boolean action flags such as "turned".
function candidates(item) {
  const m = getSimulation(item.simulation.module);
  const params = item.simulation.params;
  const initial = m.initialState(params);
  const flags = Object.keys(initial).filter((k) => typeof initial[k] === "boolean");
  const combos = flags.length ? [true, false].map((v) => Object.fromEntries(flags.map((f) => [f, v]))) : [{}];
  const out = [];
  for (const st of stateSpace(m, params)) for (const combo of combos) out.push(m.derive({ ...st, ...combo }, params));
  return { m, params, out };
}

// The set-up a persona aims for: a solution if it knows, else its misconception's typical set-up or any wrong one.
function experimentTarget(item, persona, knows, rng) {
  const { m, params, out } = candidates(item);
  if (knows) return item.solution ? m.derive({ ...m.initialState(params), ...item.solution }, params) : out.find((s) => evaluateCheck(item.check, s));
  const wrong = out.filter((s) => !evaluateCheck(item.check, s));
  const diag = (item.diagnoses ?? []).find((d) => d.misconception && d.misconception === persona.misconception);
  const typical = diag ? wrong.filter((s) => evaluateCheck(diag.when, s)) : [];
  const pool = typical.length ? typical : wrong;
  return pool[Math.floor(rng() * pool.length)];
}

async function simulate(name, persona, browser) {
  const rng = seeded([...name].reduce((a, c) => a * 31 + c.charCodeAt(0), 7));
  const context = await browser.newContext({ ...devices["Pixel 7"] });
  await context.clock.install({ time: START });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const memory = { seen: {}, lastSuccess: {} };
  const report = { persona: name, describe: persona.describe, errors, deadEnds: [], days: [], chapters: 0 };
  let now = START;
  let shot = 0;

  const click = async (locator) => {
    if ((await locator.count()) && (await locator.first().isEnabled())) {
      await locator.first().click();
      await page.waitForTimeout(30);
      return true;
    }
    return false;
  };
  const navNext = page.locator("nav.bottom .nav-next:not([disabled]):not([hidden])");

  // Answers whatever is open on the screen; returns false if there was nothing to do.
  async function act() {
    // practice step
    const input = page.locator(".step.active input");
    if (await input.count()) {
      // Regenerate the problem from its seed, so this works for any generator.
      const stepsEl = page.locator(".practice .steps").last();
      const skillId = await stepsEl.getAttribute("data-skill");
      const skill = content.skills.find((s) => s.id === skillId) ?? content.skills[0];
      const problem = getGenerator(skill.generator.module).generate(skill.generator.params ?? {}, seededRandom(Number(await stepsEl.getAttribute("data-seed"))), content.course.language);
      const done = await page.locator(".steps .step.done").count();
      const knows = persona.knows(memory, skill.id, rng, now);
      const right = problem.steps[done].answer;
      let value = right;
      if (!knows && done > 0) {
        const { f1, a1, a2 } = problem.values ?? {};
        value = skill.generator.module === "lever-balance" ? (persona.errorRule === "inverse-ratio" ? (f1 * a2) / a1 : f1 * a1 * a2) : right * 2 + 1;
      }
      const wrong = Math.abs(value - right) > 1e-9; // an error rule can coincide with the answer (a2 = 1)
      memory.seen[skill.id] = (memory.seen[skill.id] ?? 0) + 1;
      if (knows) memory.lastSuccess[skill.id] = now;
      await input.fill(String(value).replace(".", ","));
      await click(page.locator(".step.active button.primary"));
      if (wrong) {
        // after a wrong step, use the hint ladder to the end and type the solution
        const hint = page.locator(".step.active button:not(.primary)");
        while ((await hint.count()) && (await hint.first().isEnabled())) await hint.first().click();
        await input.fill(String(right).replace(".", ","));
        await click(page.locator(".step.active button.primary"));
      }
      return true;
    }
    if (await click(page.locator(".step-next"))) return true; // walkthrough
    if (persona.skipExamples && (await click(page.locator(".practice button.link")))) return true;
    if (await click(page.locator(".practice button.primary:text-is('Verstanden, jetzt selbst')"))) return true;

    const promptEl = page.locator("section.item .item-prompt");
    const n = await promptEl.count();
    if (!n) return false;
    // The item can re-render between count() and innerText(); retry on the next pass instead of waiting 30 s.
    const text = await promptEl.last().innerText({ timeout: 2000 }).catch(() => null);
    if (text === null) return true;
    const item = itemByPrompt.get(plain(text));
    if (!item) return false;
    const root = page.locator("section.item").last();
    const concept = item.concepts[0];
    const knows = persona.knows(memory, concept, rng, now);
    const learn = (ok) => {
      for (const c of item.concepts) {
        memory.seen[c] = (memory.seen[c] ?? 0) + 1;
        if (ok) memory.lastSuccess[c] = now;
      }
    };

    // confidence pending
    const conf = root.locator(".item-footer .row button");
    if ((await root.locator(".item-footer p.muted").count()) && (await conf.count()) === 3) {
      const correct = root.__correct ?? knows;
      const label = { sure: "sicher", unsure: "unsicher", guessed: "geraten" }[persona.confidence(correct, rng)];
      return click(root.locator(`.item-footer button:text-is('${label}')`));
    }
    if (await click(root.locator("button:text-is('Nochmal versuchen')"))) return true;

    if (item.check && (await root.locator(".sim-check").count())) {
      // Set the simulation up with its own buttons, the way a learner on a phone would.
      const target = experimentTarget(item, persona, knows, rng);
      const vars = getSimulation(item.simulation.module).variables(item.simulation.params).filter((v) => !v.fixed);
      const stage = root.locator(".sim-stage").first();
      for (const v of vars) {
        const current = JSON.parse(await stage.getAttribute("data-state"))[v.key];
        const steps = Math.round((target[v.key] - current) / v.step);
        for (let i = 0; i < Math.abs(steps); i++) await stage.locator(`.sim-ctl[data-key="${v.key}"][data-dir="${Math.sign(steps)}"]`).click();
      }
      const now = JSON.parse(await stage.getAttribute("data-state"));
      if (typeof target.turned === "boolean" && now.turned !== target.turned) await stage.locator(".sim-action").click();
      learn(knows);
      return click(root.locator(".sim-check"));
    }

    if (item.options?.length) {
      const free = root.locator(".options button.option:not([disabled]):not(.right):not(.wrong)");
      if (!(await free.count())) return false;
      const texts = await free.allInnerTexts();
      const opts = texts.map((t) => item.options.find((o) => plain(o.text) === plain(t)));
      let pick = opts.findIndex((o) => o?.correct);
      const trap = opts.findIndex((o) => o?.misconception && o.misconception === persona.misconception);
      if (trap >= 0) pick = trap;
      else if (!knows) {
        const wrong = opts.map((o, i) => (o?.correct ? -1 : i)).filter((i) => i >= 0);
        if (wrong.length) pick = wrong[Math.floor(rng() * wrong.length)];
      }
      learn(Boolean(opts[pick]?.correct));
      await free.nth(pick).click();
      return true;
    }
    if (item.order?.length) {
      const pool = root.locator(".options button.option");
      if (await pool.count()) {
        const order = knows ? item.order : [...item.order].reverse();
        for (const step of order) await root.locator(".options button.option", { hasText: step }).first().click();
        learn(knows);
        return true;
      }
      return click(root.locator(".item-footer button.primary:text-is('Prüfen')"));
    }
    if (item.rubric?.length) {
      const area = root.locator("textarea:not([readonly])");
      if (await area.count()) {
        await area.fill(knows ? item.modelAnswer : "Weiß ich nicht genau.");
        return click(root.locator("button:text-is('Musterantwort zeigen')"));
      }
      const boxes = root.locator(".criterion input:not([disabled])");
      if (await boxes.count()) {
        const total = await boxes.count();
        for (let i = 0; i < (knows ? total : 0); i++) await boxes.nth(i).check();
        learn(knows);
        return click(root.locator("button:text-is('Übernehmen')"));
      }
    }
    return false;
  }

  // Runs until the screen shows `doneText`; records a dead end if nothing moves.
  async function runUntil(doneText, where) {
    let idle = 0;
    for (let step = 0; step < MAX_STEPS; step++) {
      const text = await page.innerText("main");
      if (doneText.test(text)) return true;
      if (await act()) {
        idle = 0;
        continue;
      }
      if (/von 3 ohne Hilfe/.test(text) && (await click(page.locator(".practice .item-footer button:text-is('Nächste Aufgabe')")))) continue;
      if (SHOTS && name === "novice" && now === START) await page.screenshot({ path: `${SHOTS}/${String(shot++).padStart(3, "0")}.png`, fullPage: true });
      if (await click(navNext)) {
        idle = 0;
        continue;
      }
      if (++idle > 20) break;
      await page.waitForTimeout(50);
    }
    report.deadEnds.push({ where, day: (now - START) / DAY, screen: (await page.innerText("main")).slice(0, 300) });
    return false;
  }

  await page.goto(`file://${html}`);
  await page.waitForTimeout(300);
  await click(page.locator("button:text-is('Ohne Chat weiter')"));

  // Day 0: work through every chapter.
  for (const chapter of content.chapters) {
    await click(page.locator(".chapter-link", { hasText: chapter.title }));
    if (await runUntil(/Kapitel abgeschlossen/, `chapter ${chapter.id}`)) report.chapters++;
    await page.locator("header .title").click();
    await page.waitForTimeout(100);
  }

  // Following days: open the artifact each morning and do the review round if something is due.
  for (let day = 1; day <= DAYS; day++) {
    now = START + day * DAY;
    await context.clock.setSystemTime(now);
    await page.reload();
    await page.waitForTimeout(150);
    const button = page.locator("button.big", { hasText: "Wiederholen" });
    if (!(await button.count())) {
      report.days.push({ day, items: 0 });
      continue;
    }
    const due = Number((await button.innerText()).match(/(\d+)/)[1]);
    await button.click();
    await runUntil(/Runde geschafft/, `review day ${day}`);
    report.days.push({ day, due });
  }

  const events = await page.evaluate(() => new Promise((res) => {
    const open = indexedDB.open("learning-harness");
    open.onsuccess = () => {
      const all = open.result.transaction("events").objectStore("events").getAll();
      all.onsuccess = () => res(all.result.map((r) => r.event));
    };
  }));
  await context.close();
  return { report, events };
}

function analyse(report, events) {
  const reviews = events.filter((e) => e.type === "item.answered" && !e.data.pretest && Date.parse(e.time) >= START + DAY);
  const state = deriveState(events, content, START + (DAYS + 1) * DAY);
  report.reviewItems = reviews.length;
  // Right after the first lesson nothing may look "solid for weeks": one sitting is not spaced practice.
  const dayZero = deriveState(events.filter((e) => Date.parse(e.time) < START + DAY), content, START + DAY - 1);
  report.dayZeroMax = Math.max(0, ...[...dayZero.units.values()].map((u) => u.card?.stability ?? 0));
  report.reviewDays = report.days.filter((d) => d.due).length;
  // Size of each review round: units actually worked per day (the app caps a round at 15). A meaning
  // question right after a practice task belongs to that task. The due count is the backlog, reported apart.
  const perDay = new Map();
  let prev = null;
  for (const e of [...events].sort((a, b) => Date.parse(a.time) - Date.parse(b.time))) {
    const day = Math.floor((Date.parse(e.time) - START) / DAY);
    if (day >= 1 && (e.type === "practice.completed" || (e.type === "item.answered" && !e.data.pretest && prev !== "practice.completed")))
      perDay.set(day, (perDay.get(day) ?? 0) + 1);
    if (e.type === "item.answered" || e.type === "practice.completed") prev = e.type;
  }
  report.maxPerDay = Math.max(0, ...perDay.values());
  report.maxBacklog = Math.max(0, ...report.days.map((d) => d.due ?? 0));
  const lastWeek = report.days.filter((d) => d.day > DAYS - 7).map((d) => d.due ?? 0);
  report.backlogShrinks = report.maxBacklog <= REVIEW_CAP || Math.max(0, ...lastWeek) < report.maxBacklog;
  report.accuracy = reviews.length ? Math.round((100 * reviews.filter((e) => e.data.correct).length) / reviews.length) : null;
  report.units = Object.fromEntries([...state.units].filter(([id]) => !id.startsWith("bridge:")).map(([id, u]) => [id, {
    introduced: u.introduced,
    stabilityDays: u.card ? Math.round(u.card.stability * 10) / 10 : null,
    recurring: Object.entries(u.misconceptions).filter(([, n]) => n >= 2).map(([m]) => m),
  }]));
  report.targeted = reviews.filter((e) => {
    const item = content.items.find((i) => i.id === e.data.item);
    return [...(item?.options ?? []), ...(item?.diagnoses ?? [])].some((o) => o.misconception === MISCONCEPTION);
  }).length;
  return report;
}

const checks = [];
const check = (persona, name, ok, detail) => checks.push({ persona, name, ok: Boolean(ok), detail });

const browser = await chromium.launch();
const results = {};
for (const [name, persona] of Object.entries(PERSONAS)) {
  if (only && only !== name) continue;
  const { report, events } = await simulate(name, persona, browser);
  results[name] = analyse(report, events);
  const r = results[name];
  check(name, "no page errors", r.errors.length === 0, r.errors.slice(0, 3).join("; "));
  check(name, "no dead ends", r.deadEnds.length === 0, JSON.stringify(r.deadEnds[0] ?? ""));
  check(name, "all chapters completed", r.chapters === content.chapters.length, `${r.chapters}/${content.chapters.length}`);
  check(name, "every concept and skill scheduled", Object.values(r.units).every((u) => u.introduced) && Object.keys(r.units).length >= content.concepts.length, JSON.stringify(Object.keys(r.units)));
  check(name, "after the first lesson no stability above 4 days", r.dayZeroMax <= 4, `max ${Math.round(r.dayZeroMax * 10) / 10}`);
  check(name, "review rounds stay short (at most 15 per day)", r.maxPerDay <= REVIEW_CAP, `max ${r.maxPerDay}`);
  check(name, "the backlog of due units does not keep growing", r.backlogShrinks, `peak ${r.maxBacklog}`);
}
await browser.close();

const r = results;
if (r.expert && r.novice) check("expert/novice", "an expert reviews less often than a novice", r.expert.reviewItems < r.novice.reviewItems, `${r.expert.reviewItems} vs ${r.novice.reviewItems}`);
if (r.expert) check("expert", "intervals grow beyond a week", Object.values(r.expert.units).every((u) => u.stabilityDays > 7), JSON.stringify(Object.fromEntries(Object.entries(r.expert.units).map(([k, u]) => [k, u.stabilityDays]))));
if (r.forgetful && r.expert) check("forgetful", "a forgetful learner gets more reviews than an expert", r.forgetful.reviewItems > r.expert.reviewItems, `${r.forgetful.reviewItems} vs ${r.expert.reviewItems}`);
if (r.misconception) {
  check("misconception", "the misconception is detected as recurring", Object.values(r.misconception.units).some((u) => u.recurring.includes(MISCONCEPTION)), JSON.stringify(r.misconception.units));
  check("misconception", "items challenging it come back in reviews", r.misconception.targeted >= 3, `${r.misconception.targeted} targeted review items`);
}

console.log(`\nSimulated learners, ${DAYS} days, ${content.course.id} ${content.course.version}\n`);
console.log("persona        review items  review days  max/day  backlog  accuracy  stability (days) per unit");
for (const [name, x] of Object.entries(results)) {
  const stab = Object.entries(x.units).map(([k, u]) => `${k}=${u.stabilityDays}`).join(" ");
  console.log(`${name.padEnd(14)} ${String(x.reviewItems).padStart(12)}  ${String(x.reviewDays).padStart(11)}  ${String(x.maxPerDay).padStart(7)}  ${String(x.maxBacklog).padStart(7)}  ${String(x.accuracy ?? "-").padStart(7)}%  ${stab}`);
}
console.log("");
for (const c of checks) console.log(`${c.ok ? "ok  " : "FAIL"} ${c.persona}: ${c.name}${c.ok ? "" : ` (${c.detail})`}`);
process.exit(checks.every((c) => c.ok) ? 0 : 1);
