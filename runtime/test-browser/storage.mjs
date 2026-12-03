// The IndexedDB store in a real browser (Chromium via Playwright): appends, duplicates, concurrent
// appends, order, paging, and that everything survives a reload. Run: node runtime/test-browser/storage.mjs
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join, extname } from "node:path";

const root = fileURLToPath(new URL("../src/", import.meta.url));
const server = createServer(async (req, res) => {
  if (req.url === "/") return res.end('<!doctype html><script type="module">import { createBrowserStore } from "/storage/browser.js"; window.createBrowserStore = createBrowserStore; window.ready = true;</script>');
  try {
    const body = await readFile(join(root, req.url));
    res.writeHead(200, { "Content-Type": extname(req.url) === ".js" ? "text/javascript" : "text/plain" }).end(body);
  } catch {
    res.writeHead(404).end();
  }
}).listen(0);
const url = `http://127.0.0.1:${server.address().port}/`;
const { chromium } = createRequire(import.meta.url)("playwright");
const browser = await chromium.launch();
const page = await (await browser.newContext()).newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const fails = [];
const check = (name, ok, detail = "") => (ok ? console.log(`ok   ${name}`) : (fails.push(name), console.log(`FAIL ${name} ${detail}`)));

await page.goto(url);
await page.waitForFunction(() => window.ready);
const first = await page.evaluate(async () => {
  const store = await createBrowserStore("c1");
  const ev = (i) => ({ id: `E${String(i).padStart(4, "0")}`, type: "x", data: { i } });
  const a = await store.append([ev(1), ev(2), ev(3)]);
  const dup = await store.append([ev(2), ev(4)]);
  // many concurrent appends, as the UI fires them without waiting
  await Promise.all(Array.from({ length: 50 }, (_, k) => store.append([ev(100 + k)])));
  const page1 = await store.read({ limit: 10 });
  const rest = await store.read({ after: page1.cursor, limit: 1000 });
  return { a, dup, total: page1.events.length + rest.events.length, firstIds: page1.events.slice(0, 4).map((e) => e.id) };
});
check("append accepts new events", first.a.accepted === 3 && first.a.duplicates === 0, JSON.stringify(first.a));
check("duplicates are skipped", first.dup.accepted === 1 && first.dup.duplicates === 1, JSON.stringify(first.dup));
check("concurrent appends all land, paging reads everything", first.total === 54, `total ${first.total}`);
check("order is append order", first.firstIds.join() === "E0001,E0002,E0003,E0004", first.firstIds.join());

await page.reload();
await page.waitForFunction(() => window.ready);
const after = await page.evaluate(async () => {
  const store = await createBrowserStore("c1");
  const other = await createBrowserStore("c2");
  await other.append([{ id: "X1", type: "x", data: {} }]);
  const all = await store.read({ limit: 1000 });
  return { total: all.events.length, other: (await other.read({})).events.length };
});
check("everything survives a reload", after.total === 54, `total ${after.total}`);
check("courses are kept apart", after.other === 1, `c2 has ${after.other}`);
const noPersist = await page.evaluate(async () => {
  delete StorageManager.prototype.persist; // older browsers have navigator.storage without persist()
  try {
    await createBrowserStore("c3");
    return "ok";
  } catch (e) {
    return e.message;
  }
});
check("works without navigator.storage.persist", noPersist === "ok", noPersist);
check("no page errors", errors.length === 0, errors.join("; "));
await browser.close();
server.close();
process.exit(fails.length ? 1 : 0);
