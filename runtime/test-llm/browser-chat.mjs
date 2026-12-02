// End-to-end check of the learning chat in a real (headless) phone browser against a real model:
// sets up the chat in the form at the bottom of the home screen, asks a question in a chapter, checks the answer and the log.
// Needs Playwright with Chromium and an LLM API; run after `python3 scripts/build.py examples/harness-test/content.json`:
//   LLM_ENDPOINT=https://api.anthropic.com/v1 LLM_MODEL=claude-opus-5-5 LLM_API_KEY=... node test-llm/browser-chat.mjs
// Behind an HTTP proxy set LLM_BROWSER_PROXY=http://host:port. Never commit a key.
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";

const { LLM_ENDPOINT, LLM_MODEL, LLM_API_KEY, LLM_BROWSER_PROXY } = process.env;
if (!LLM_ENDPOINT || !LLM_MODEL) {
  console.log("skipped: set LLM_ENDPOINT, LLM_MODEL and LLM_API_KEY");
  process.exit(0);
}
const { chromium, devices } = createRequire(import.meta.url)("playwright");
const { course } = JSON.parse(readFileSync(new URL("../../examples/harness-test/content.json", import.meta.url), "utf8"));
const file = fileURLToPath(new URL(`../../dist/${course.id}-${course.version}.html`, import.meta.url));
const browser = await chromium.launch(LLM_BROWSER_PROXY ? { proxy: { server: LLM_BROWSER_PROXY } } : {});
const page = await (await browser.newContext({ ...devices["Pixel 7"] })).newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const fail = async (message) => {
  console.error(`FAIL: ${message}`);
  await browser.close();
  process.exit(1);
};

await page.goto(`file://${file}`);
await page.click("details.chat-setup summary");
await page.fill(".llm-form .field:nth-of-type(1) input", LLM_ENDPOINT);
await page.fill(".llm-form .field:nth-of-type(2) input", LLM_MODEL);
await page.fill(".llm-form .field:nth-of-type(3) input", LLM_API_KEY ?? "");
await page.click(".llm-form .row button:first-child");
await page.waitForFunction(() => !document.querySelector(".llm-form ul").textContent.includes("…"), null, { timeout: 60000 });
const test = await page.innerText(".llm-form ul");
if (!test.startsWith("✓")) await fail(`connection test: ${test}`);
await page.click(".llm-form .row button.primary");
await page.click("button.primary.big");
for (let i = 0; i < 6 && !(await page.locator(".block-explanation").count()); i++) {
  if (await page.locator(".options button.option:not([disabled])").count()) await page.locator(".options button.option").first().click();
  await page.locator("nav.bottom .nav-next").click();
  await page.waitForTimeout(200);
}
await page.click("header button.icon >> nth=0");
await page.fill(".chat-inline textarea", "Warum geht die Tür an den Scharnieren schwerer auf, obwohl ich gleich fest drücke? Schau auch nach, was der Kurs zum Hebelarm sagt.");
await page.click(".chat-inline .chat-input button");
await page.waitForFunction(() => document.querySelector(".chat-inline .chat-input button")?.disabled === false && document.querySelectorAll(".chat-a").length > 0 && !document.querySelector(".chat-a:last-of-type")?.textContent.startsWith("…"), null, { timeout: 180000 });
const answer = await page.locator(".chat-a").last().innerText();
const log = await page.evaluate(() => new Promise((resolve) => {
  const open = indexedDB.open("learning-harness");
  open.onsuccess = () => {
    const all = open.result.transaction("events").objectStore("events").getAll();
    all.onsuccess = () => resolve(all.result.map((r) => r.event).filter((e) => e.type === "chat.message").map((e) => e.data));
  };
}));
await browser.close();
if (answer.length < 40) await fail(`answer too short: ${answer}`);
if (log.length !== 2 || log[1].role !== "assistant") await fail(`chat not logged: ${JSON.stringify(log)}`);
if (errors.length) await fail(errors.join("; "));
console.log(`ok: ${answer.length} characters, tools: ${(log[1].toolCalls ?? []).map((t) => t.name).join(", ") || "none"}, model: ${log[1].model}`);
