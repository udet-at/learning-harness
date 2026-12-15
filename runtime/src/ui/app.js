// Runtime shell: start-up, screens (overview, chapter, review, learning state, settings) and logging.
import { h, clear, append } from "./dom.js";
import { strings } from "./i18n.js";
import { renderMarkdown } from "./markdown.js";
import { renderBlock, readingLinks } from "./blocks.js";
import { renderItem, isSupported } from "./items.js";
import { renderPractice } from "./practice-view.js";
import { createEvent } from "../events.js";
import { deriveState, BRIDGE_PREFIX } from "../state.js";
import { selectItem } from "../select-item.js";
import { readAll, exportLog, importLog } from "../storage/store.js";
import { ulid } from "../ulid.js";
import { createChat, saveLlmSettings, loadLlmSettings, browserAdapter } from "../chat/chat.js";
import { chatSection, llmSettingsForm } from "./chat-view.js";

const DAY = 86400000;
const REVIEW_ROUND_MAX = 15;
const key = (name, course) => `learning-harness:${name}${course ? `:${course}` : ""}`;

function kvGet(name, fallback = null) {
  try {
    return globalThis.localStorage?.getItem(name) ?? fallback;
  } catch {
    return fallback;
  }
}
function kvSet(name, value) {
  try {
    globalThis.localStorage?.setItem(name, value);
  } catch {
    /* storage may be unavailable (private mode, sandbox) */
  }
}

export function isSafariLike(nav = globalThis.navigator) {
  const ua = nav?.userAgent ?? "";
  const iOS = /iPad|iPhone|iPod/.test(ua) || (nav?.platform === "MacIntel" && nav?.maxTouchPoints > 1);
  return iOS || (/Safari\//.test(ua) && !/Chrome|Chromium|CriOS|Edg|Firefox|FxiOS|Android/.test(ua));
}

export async function startApp({ root, content, store, chatAdapter = null }) {
  const course = content.course;
  const t = strings(course.language);
  document.documentElement.lang = course.language;
  document.title = course.title;

  let device = kvGet(key("device"));
  if (!device) kvSet(key("device"), (device = ulid()));
  const settings = JSON.parse(kvGet(key("settings", course.id), "{}"));
  settings.dual ??= Boolean(course.bridgeLanguage);

  const ctx = {
    t, content, store, llm: null, settings, device, session: ulid(), events: await readAll(store), state: null, seenTerms: new Set(),
    async log(type, data) {
      const event = createEvent({ course: course.id, courseVersion: course.version, device, session: ctx.session, type, data });
      ctx.events.push(event);
      ctx.state = deriveState(ctx.events, content);
      await store.append([event]);
      return event;
    },
    saveSettings() {
      kvSet(key("settings", course.id), JSON.stringify(settings));
    },
  };
  ctx.state = deriveState(ctx.events, content);
  ctx.readingLinks = (item, misconception) => readingLinks(ctx, item, misconception);
  ctx.llm = chatAdapter ? createChat(ctx, chatAdapter) : null;
  await ctx.log("session.started", { environment: store.kind === "claude" ? "claude" : location.protocol === "file:" ? "file" : "web", adapter: store.kind });
  addEventListener("pagehide", () => store.append([createEvent({ course: course.id, courseVersion: course.version, device, session: ctx.session, type: "session.ended", data: {} })]));

  // App frame: header and bottom bar stand still, only the content scrolls (with the chat below it,
  // or, docked on wide screens, in its own scrolling sidebar).
  const header = h("header", { class: "top" });
  const page = h("div", { class: "page" });
  const main = h("main", { class: "scroller" }, page);
  const side = h("aside", { class: "chat-side" });
  const backBtn = h("button", { class: "nav-back" }, t.back);
  const nextBtn = h("button", { class: "primary nav-next" }, t.next);
  const overviewBtn = h("button", { class: "nav-overview", "aria-expanded": "false" }, `☰ ${t.overviewShort}`);
  const panel = h("div", { class: "overview-panel", hidden: true });
  const bar = h("nav", { class: "bottom" }, panel, backBtn, overviewBtn, nextBtn);
  let onBack = null;
  let onNext = null;
  backBtn.addEventListener("click", () => onBack?.());
  nextBtn.addEventListener("click", () => {
    if (nextBtn.disabled || !onNext) return;
    nextBtn.disabled = true; // no double steps
    onNext();
  });
  const closePanel = () => {
    panel.hidden = true;
    overviewBtn.setAttribute("aria-expanded", "false");
  };
  overviewBtn.addEventListener("click", () => {
    if (!panel.hidden) return closePanel();
    clear(panel).append(overviewPanel());
    panel.hidden = false;
    overviewBtn.setAttribute("aria-expanded", "true");
  });
  main.addEventListener("pointerdown", closePanel);
  ctx.nav = {
    set({ back = null, next = null, label = t.next, enabled = false } = {}) {
      onBack = back;
      onNext = next;
      backBtn.style.visibility = back ? "visible" : "hidden";
      nextBtn.style.visibility = next ? "visible" : "hidden";
      nextBtn.textContent = label;
      nextBtn.disabled = !enabled;
    },
    enable() {
      nextBtn.disabled = false;
    },
  };
  ctx.scrollTop = () => (main.scrollTop = 0);
  root.classList.add("shell");
  clear(root).append(header, main, side, chatResizer(root, t), bar);
  // The chat lives below the content, or in the sidebar when docked on a wide screen.
  const wide = typeof matchMedia === "function" ? matchMedia("(min-width: 64rem)") : null;
  const placeChat = () => {
    if (!ctx.chatEl) return;
    const docked = document.body.classList.contains("chat-docked") && wide?.matches;
    root.classList.toggle("docked", Boolean(docked));
    (docked ? side : page).append(ctx.chatEl);
  };
  ctx.placeChat = placeChat;
  wide?.addEventListener?.("change", placeChat);
  // The page decides which chat conversation is shown.
  const setPage = (key) => {
    ctx.page = key;
    ctx.chatEl?.refresh();
  };
  const show = (screen, ...args) => {
    closePanel();
    ctx.nav.set();
    setPage(screen.name);
    ctx.currentSection = null; // chapter screens set it per block
    clear(page).append(screen(...args));
    if (ctx.llm) {
      chatSection(ctx);
      placeChat();
    } else root.classList.remove("docked");
    ctx.scrollTop();
  };

  // Overview, opened upwards from the bottom bar: jump to any section already worked through.
  function overviewPanel() {
    const visited = new Set(ctx.events.filter((e) => e.type === "block.opened").map((e) => `${e.data.chapter}/${e.data.block}`));
    const here = ctx.currentSection ? `${ctx.currentSection.chapter}/${ctx.currentSection.block}` : null;
    const firstOpen = content.chapters.find((c) => !ctx.state.completedChapters.has(c.id));
    const link = (text, onclick, extra = "") => h("button", { class: `ov-link ${extra}`, onclick }, text);
    const list = h("div", { class: "ov-list" });
    list.append(link(`⌂ ${t.home}`, () => show(home)));
    const due = dueUnits();
    if (due.length) list.append(link(`↻ ${t.review(due.length)}`, () => show(reviewScreen)));
    for (const chapter of content.chapters) {
      const done = ctx.state.completedChapters.has(chapter.id);
      const blocks = chapter.blocks.filter((b) => done || visited.has(`${chapter.id}/${b.id}`));
      const startable = done || blocks.length || chapter === firstOpen;
      list.append(h("p", { class: `ov-chapter${startable ? "" : " locked"}` }, chapter.title, done ? h("span", { class: "badge" }, " ✓") : null));
      if (!blocks.length && chapter === firstOpen) list.append(link(t.start, () => show(chapterScreen, chapter), "ov-block"));
      for (const b of blocks) {
        const key = `${chapter.id}/${b.id}`;
        list.append(link(b.title ?? t.blockTypes?.[b.type] ?? b.type, () => show(chapterScreen, chapter, b.id), `ov-block${key === here ? " current" : ""}`));
      }
    }
    list.append(link(t.overview, () => show(overviewScreen)), link(`⚙ ${t.settings}`, () => show(settingsScreen)));
    return list;
  }
  const nav = () =>
    append(clear(header), [
      h("button", { class: "title", onclick: () => show(home) }, course.title),
      h("span", { class: "spacer" }),
      ctx.llm ? h("button", { class: "icon", "aria-label": t.chat, title: t.chat, onclick: () => chatSection(ctx).focusInput() }, "💬") : null,
      h("button", { class: "icon", "aria-label": t.settings, title: t.settings, onclick: () => show(settingsScreen) }, "⚙"),
    ]);
  nav();
  show(home);
  return ctx;

  // ---------- screens ----------

  function home() {
    const el = h("div", { class: "screen" });
    el.append(h("p", { class: "goal" }, course.goal));
    // The way in comes first: review if something is due, otherwise start or continue.
    const due = dueUnits();
    const target = resumeTarget();
    if (due.length) el.append(h("button", { class: "primary big", onclick: () => show(reviewScreen) }, t.review(due.length)));
    if (target) el.append(h("button", { class: due.length ? "big" : "primary big", onclick: () => show(chapterScreen, target.chapter, target.block) }, `${ctx.state.bookmark ? t.continue : t.start}: ${target.chapter.title}`));
    if (!due.length && !target) el.append(h("p", { class: "muted" }, t.noReview));
    el.append(...banners());
    el.append(
      h("h2", {}, t.chapters),
      h("ul", { class: "chapters" }, content.chapters.map((c) =>
        h("li", {}, h("button", { class: "chapter-link", onclick: () => show(chapterScreen, c) }, c.title, ctx.state.completedChapters.has(c.id) ? h("span", { class: "badge" }, `✓ ${t.chapterDone}`) : null)))),
      h("button", { class: "link", onclick: () => show(overviewScreen) }, t.overview),
    );
    // Optional chat set-up, unobtrusive at the very bottom.
    if (!ctx.llm && store.kind !== "claude" && store.kind !== "server") {
      el.append(h("details", { class: "chat-setup" },
        h("summary", {}, `💬 ${t.llmTitle}`),
        h("p", { class: "muted small" }, t.llmIntro),
        llmForm({})));
    }
    return el;
  }

  function banners() {
    const list = [];
    const safe = store.kind === "claude" || store.kind === "server";
    if (store.kind === "browser" && isSafariLike() && !kvGet(key("safari-dismissed", course.id))) {
      const box = h("div", { class: "banner warn" },
        h("strong", {}, t.safariTitle), h("p", {}, t.safariText), h("ul", {}, t.safariAlternatives.map((a) => h("li", {}, a))),
        h("button", { onclick: () => { kvSet(key("safari-dismissed", course.id), "1"); box.remove(); } }, t.dismiss));
      list.push(box);
    }
    if (store.kind === "memory") list.push(h("div", { class: "banner warn" }, t.memoryWarning, " ", exportButton()));
    // Never exported: count from the first answer, so the reminder comes after a week of learning, not at once.
    const firstLearned = ctx.events.find((e) => e.type === "item.answered" || e.type === "practice.completed");
    const lastExport = Number(kvGet(key("last-export", course.id), 0)) || (firstLearned ? Date.parse(firstLearned.time) : Date.now());
    const learned = ctx.events.some((e) => e.type === "item.answered" || e.type === "practice.completed");
    if (!safe && learned && Date.now() - lastExport > 7 * DAY) list.push(h("div", { class: "banner" }, t.exportReminder, " ", exportButton()));
    if (!safe && !learned) list.push(h("div", { class: "banner" }, t.importOffer, " ", importButton()));
    return list;
  }

  function exportButton() {
    return h("button", {
      onclick: async () => {
        const text = await exportLog(store, course.id);
        const filename = `${course.id}-${new Date().toISOString().slice(0, 10)}.learning-log.ndjson`;
        // Inside a Claude artifact plain downloads are blocked; the "downloads" capability offers the file instead.
        const downloads = globalThis.claude?.use ? await globalThis.claude.use("downloads").catch(() => null) : null;
        if (downloads) {
          await downloads.save({ filename, data: new Blob([text], { type: "application/x-ndjson" }) }).catch(() => {});
          kvSet(key("last-export", course.id), String(Date.now()));
          return;
        }
        const url = URL.createObjectURL(new Blob([text], { type: "application/x-ndjson" }));
        const a = h("a", { href: url, download: filename });
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
        kvSet(key("last-export", course.id), String(Date.now()));
      },
    }, t.exportLog);
  }

  function importButton() {
    const input = h("input", {
      type: "file", accept: ".ndjson,.jsonl,.json,.txt,application/x-ndjson", hidden: true,
      onchange: async () => {
        const file = input.files?.[0];
        if (!file) return;
        const { accepted, duplicates } = await importLog(store, await file.text(), course.id);
        await ctx.log("log.imported", { source: file.name, count: accepted });
        ctx.events = await readAll(store);
        ctx.state = deriveState(ctx.events, content);
        show(home);
        main.prepend(h("p", { class: "feedback ok" }, t.imported(accepted, duplicates))); // alert() is refused in sandboxed frames
      },
    });
    return h("span", {}, input, h("button", { onclick: () => input.click() }, t.importLog));
  }

  function llmForm({ onSkip }) {
    return llmSettingsForm(ctx, {
      settings: loadLlmSettings(),
      onSkip,
      test: (settings) => browserAdapter(settings).test(),
      onSave: (settings) => {
        if (!settings.endpoint || !settings.model) return;
        saveLlmSettings(settings);
        kvSet(key("llm-asked"), "1");
        ctx.llm = createChat(ctx, browserAdapter(settings));
        ctx.chatEl = null;
        nav();
        show(home);
      },
    });
  }

  // Bookmark, falling back to the nearest section that still exists after content changes.
  function resumeTarget() {
    const bm = ctx.state.bookmark;
    const chapter = content.chapters.find((c) => c.id === bm?.chapter);
    if (chapter && !ctx.state.completedChapters.has(chapter.id)) {
      return { chapter, block: chapter.blocks.some((b) => b.id === bm.block) ? bm.block : null };
    }
    const open = content.chapters.find((c) => !ctx.state.completedChapters.has(c.id));
    return open ? { chapter: open, block: null } : null;
  }

  function dueUnits() {
    return ctx.state.due.filter((id) => ctx.settings.dual || !id.startsWith(BRIDGE_PREFIX));
  }

  function misconceptionText(id) {
    for (const c of content.concepts) for (const m of c.misconceptions ?? []) if (m.id === id) return m.text;
    return id;
  }

  // Calendar days until a time: 0 or less is due now, 0.5 later today, 1 tomorrow, n in n days.
  function calendarDays(time, now) {
    if (time <= now) return 0;
    const day = (t) => { const d = new Date(t); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()); };
    const n = Math.round((day(time) - day(now)) / DAY);
    return n === 0 ? 0.5 : n;
  }

  function introduced(id) {
    return Boolean(ctx.state.units.get(id)?.introduced);
  }

  // ---------- chapter ----------

  function chapterScreen(chapter, startBlock = null) {
    const el = h("div", { class: "screen" }, h("h1", {}, chapter.title));
    const progress = h("p", { class: "muted small" });
    const slot = h("div");
    el.append(progress, slot);
    const nav = ctx.nav;

    const opened = ctx.events.some((e) => e.type === "block.opened" && e.data.chapter === chapter.id);
    const pretest = opened ? [] : content.items.filter((i) => i.pretest && i.concepts.some((c) => chapter.concepts.includes(c)) && isSupported(i));
    let blockIndex = Math.max(0, chapter.blocks.findIndex((b) => b.id === startBlock));

    // A test item: "next" stays disabled until the answer is logged.
    const ask = (intro, item, mode, then) => {
      setPage(`item:${item.id}`);
      clear(slot).append(h("p", { class: "muted" }, intro), renderItem(ctx, item, { mode, onDone: (result) => { nav.set({ next: () => then(result), enabled: true }); } }));
      nav.set({ next: () => {}, enabled: false });
      ctx.scrollTop();
    };

    const runPretest = (i = 0) => {
      if (i >= pretest.length) return runBlock();
      progress.textContent = "";
      ask(t.pretestIntro, pretest[i], "pretest", () => runPretest(i + 1));
    };

    const runBlock = () => {
      if (blockIndex >= chapter.blocks.length) return runCheckpoint();
      const block = chapter.blocks[blockIndex];
      progress.textContent = t.progress(blockIndex + 1, chapter.blocks.length);
      ctx.currentSection = { chapter: chapter.id, block: block.id };
      setPage(`${chapter.id}/${block.id}`);
      ctx.log("block.opened", { chapter: chapter.id, block: block.id });
      nav.set({
        back: blockIndex > 0 ? () => { blockIndex--; runBlock(); } : null,
        next: () => { blockIndex++; runBlock(); },
        enabled: false,
      });
      clear(slot).append(renderBlock(ctx, block, chapter, { onDone: () => nav.enable() }));
      ctx.scrollTop();
    };

    // Checkpoint: two to three items of different types per concept; a failed concept gets one more variant.
    const runCheckpoint = () => {
      progress.textContent = t.checkpoint;
      const queue = [];
      for (const conceptId of chapter.concepts) for (let n = 0; n < 2; n++) queue.push({ conceptId, track: "concept" });
      if (ctx.settings.dual) for (const conceptId of chapter.concepts) queue.push({ conceptId, track: "bridge" });
      const retried = new Set();
      const asked = new Set(chapter.blocks.flatMap((b) => b.items ?? [])); // never repeat what the chapter just asked
      const step = () => {
        const next = queue.shift();
        if (!next) return finishChapter();
        const unitId = next.track === "bridge" ? BRIDGE_PREFIX + next.conceptId : next.conceptId;
        const item = selectItem(next.conceptId, ctx.state.units.get(unitId), content, {
          track: next.track, eligible: (i) => isSupported(i) && !asked.has(i.id) && i.concepts.every((c) => chapter.concepts.includes(c) || introduced(c)),
        });
        if (!item) return step();
        asked.add(item.id);
        ask(t.checkpointIntro, item, "checkpoint", (result) => {
          if (result?.grade === "again" && !retried.has(unitId)) {
            retried.add(unitId);
            queue.push(next); // a new variant later in the same session
          }
          step();
        });
      };
      step();
    };

    const finishChapter = async () => {
      await ctx.log("chapter.completed", { chapter: chapter.id });
      progress.textContent = "";
      clear(slot).append(h("p", { class: "feedback ok" }, t.chapterFinished));
      const nextChapter = content.chapters[content.chapters.indexOf(chapter) + 1];
      nextChapter
        ? nav.set({ next: () => show(chapterScreen, nextChapter), label: `${t.next}: ${nextChapter.title}`, enabled: true })
        : nav.set({ next: () => show(home), label: t.home, enabled: true });
    };

    queueMicrotask(() => runPretest());
    return el;
  }

  // ---------- review ----------

  function reviewScreen() {
    const el = h("div", { class: "screen" }, h("h1", {}, t.review(dueUnits().length)));
    const slot = h("div");
    el.append(slot);
    const nav = ctx.nav;
    const skills = new Map((content.skills ?? []).map((s) => [s.id, s]));
    let count = 0;
    const done = new Set();
    const present = (...nodes) => {
      clear(slot).append(...nodes.filter(Boolean));
      nav.set({ next: step, enabled: false });
      ctx.scrollTop();
    };
    const step = () => {
      const unitId = dueUnits().find((id) => !done.has(id));
      if (!unitId || count >= REVIEW_ROUND_MAX) {
        clear(slot).append(h("p", { class: "feedback ok" }, t.reviewFinished));
        nav.set({ next: () => show(home), label: t.home, enabled: true });
        return;
      }
      done.add(unitId);
      count++;
      if (skills.has(unitId)) setPage(`practice:${unitId}`);
      if (skills.has(unitId)) return present(renderPractice(ctx, skills.get(unitId), { mode: "review", onDone: () => nav.enable() }));
      const bridge = unitId.startsWith(BRIDGE_PREFIX);
      const conceptId = bridge ? unitId.slice(BRIDGE_PREFIX.length) : unitId;
      const item = selectItem(conceptId, ctx.state.units.get(unitId), content, {
        track: bridge ? "bridge" : "concept",
        eligible: (i) => isSupported(i) && i.concepts.every(introduced), // integration items once all parts are introduced
      });
      if (!item) return step();
      setPage(`item:${item.id}`);
      present(bridge ? h("p", { class: "muted small" }, t.bridge) : null, renderItem(ctx, item, { mode: "review", onDone: () => nav.enable() }));
    };
    queueMicrotask(step);
    return el;
  }

  // ---------- learning state ----------

  function overviewScreen() {
    const now = Date.now();
    const rows = [...content.concepts.map((c) => ({ id: c.id, title: c.title ?? c.core })), ...(content.skills ?? []).map((s) => ({ id: s.id, title: s.title }))].map(({ id, title }) => {
      const u = ctx.state.units.get(id);
      const misconceptions = Object.entries(u?.misconceptions ?? {}).filter(([, n]) => n >= 2).map(([m]) => misconceptionText(m));
      return h("li", { class: "concept-state" },
        h("div", {}, title),
        u?.introduced
          ? h("div", { class: "muted small" }, `${t.stability}: ${t.days(u.card.stability)} · ${t.nextDue}: ${t.dueIn(calendarDays(u.due, now))}`)
          : h("div", { class: "muted small" }, t.notYet),
        misconceptions.map((m) => h("div", { class: "small warn-text" }, `${t.recurring}: ${m}`)));
    });
    return h("div", { class: "screen" }, h("h1", {}, t.overview), h("ul", { class: "concepts" }, rows));
  }

  // ---------- settings ----------

  function settingsScreen() {
    const el = h("div", { class: "screen" }, h("h1", {}, t.settings));
    el.append(h("h2", {}, t.storage), h("p", {}, t.storageKinds[store.kind] ?? store.kind), h("div", { class: "row" }, exportButton(), importButton()));
    if (store.kind === "browser" && isSafariLike()) el.append(h("div", { class: "banner warn" }, h("strong", {}, t.safariTitle), h("ul", {}, t.safariAlternatives.map((a) => h("li", {}, a)))));
    if (course.bridgeLanguage) {
      const box = h("input", { type: "checkbox", checked: settings.dual, onchange: () => { settings.dual = box.checked; ctx.saveSettings(); } });
      el.append(h("h2", {}, t.bridge), h("label", { class: "criterion" }, box, " ", t.dualMode));
    }
    el.append(h("h2", {}, t.chat));
    if (ctx.llm && ctx.llm.adapter.kind !== "browser") el.append(h("p", {}, t.llmActive(ctx.llm.adapter.label)));
    else el.append(ctx.llm ? h("p", {}, t.llmActive(ctx.llm.adapter.label)) : h("p", { class: "muted small" }, t.noLlm), llmForm({}));
    el.append(h("p", { class: "muted small" }, `${course.id} ${course.version}`));
    return el;
  }
}

// Drag handle that sets the docked chat's width (pointer, arrow keys; double-click resets).
// The width is remembered on this device and kept between a minimum and what leaves the content room.
function chatResizer(root, t) {
  const KEY = "learning-harness:chat-width";
  const MIN = 288; // px, about 18rem
  const MIN_CONTENT = 384; // px the content keeps at least
  const handle = h("div", { class: "chat-resize", role: "separator", "aria-orientation": "vertical", tabindex: "0", "aria-label": t.chatResize, title: t.chatResize });
  const clamp = (w) => Math.round(Math.max(MIN, Math.min(w, root.clientWidth - MIN_CONTENT)));
  const current = () => root.querySelector(".chat-side")?.getBoundingClientRect().width || null;
  const apply = (w, save = true) => {
    if (w == null) {
      root.style.removeProperty("--chat-width");
      handle.removeAttribute("aria-valuenow");
      wanted = null;
      if (save) try { localStorage.removeItem(KEY); } catch {}
      return;
    }
    w = clamp(w);
    if (save) wanted = w;
    root.style.setProperty("--chat-width", `${w}px`);
    handle.setAttribute("aria-valuenow", String(w));
    if (save) try { localStorage.setItem(KEY, String(w)); } catch {}
  };
  let stored = null;
  try { stored = Number(localStorage.getItem(KEY)) || null; } catch {}
  // the width the learner chose; the shown width may be narrower while the window is small
  let wanted = stored;
  if (stored) {
    root.style.setProperty("--chat-width", `${stored}px`);
    // clamp once the frame has a size
    requestAnimationFrame(() => root.clientWidth && apply(stored, false));
  }
  handle.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    handle.setPointerCapture?.(e.pointerId);
    handle.classList.add("dragging");
    root.classList.add("resizing");
    const right = root.getBoundingClientRect().right;
    const move = (ev) => apply(right - ev.clientX, false);
    const up = (ev) => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", up);
      handle.classList.remove("dragging");
      root.classList.remove("resizing");
      apply(right - ev.clientX);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", up);
  });
  handle.addEventListener("keydown", (e) => {
    const step = e.shiftKey ? 80 : 20;
    const w = current() ?? 400;
    if (e.key === "ArrowLeft") apply(w + step); // the handle moves left, the chat grows
    else if (e.key === "ArrowRight") apply(w - step);
    else return;
    e.preventDefault();
  });
  handle.addEventListener("dblclick", () => apply(null));
  addEventListener("resize", () => wanted && apply(wanted, false));
  return handle;
}
