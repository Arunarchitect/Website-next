// app/diary/store.ts - pages in memory, saving, and drafts that survive a lost connection
//
// Every change goes to localStorage within 0.4 s and to the server about 1 s later.
// A draft is removed only after the server has confirmed it.

import { ApiError, deletePage, getDay, putPage, type Page } from "./api";

export type SaveState = "saved" | "saving" | "offline" | "signedout" | "error";
type Draft = { page: Page; token: string };

const PREFIX = "diary:draft:";
const EMPTY: Page[] = [];

/** crypto.randomUUID is missing on http://192.168.x.x, so build the id by hand. */
export function newId(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export const isBlank = (p: Page) =>
  !p.text && !p.strokes.length && !p.stickers.length && !p.texts.length;

type Content = Partial<Pick<Page, "ruled" | "text" | "strokes" | "stickers" | "texts">>;
type Change = { before: Content; after: Content };
/** One step of undo. It can touch several pages, when text runs on to the next one. */
type Step = { key: string; started: number; at: number; page: string; changes: Map<string, Change> };

export class DiaryStore {
  /** Called when a page was changed on two devices: this device's version is now `copy`. */
  onConflict: (original: string, copy: Page) => void = () => {};
  /** Called after a save, so the calendar can mark the day. */
  onSaved: (page: Page) => void = () => {};

  /** Is this the diary's owner, who decides who else may use it? */
  canManage = false;

  private pages = new Map<string, Page>();
  private days = new Map<string, Page[]>(); // cache of day(), cleared on change
  private dirty = new Set<string>();
  private tokens = new Map<string, string>(); // kept until the save is confirmed
  private inflight = new Map<string, Promise<void>>();
  private changed = new Map<string, number>(); // page -> tick of its last change
  private deleted = new Set<string>();
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private draftTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private listeners = new Set<() => void>();
  private steps = new Map<string, { undo: Step[]; redo: Step[] }>(); // per day
  private recording: Map<string, Change> | null = null;
  private tick = 0;
  private user: number | null = null;
  private retryDelay = 4000;
  private problem: { state: "offline" | "signedout" | "error"; message: string } | null = null;

  // ── reading ──────────────────────────────────────────────────────────────
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };

  day = (date: string): Page[] => {
    let list = this.days.get(date);
    if (!list) {
      list = [...this.pages.values()]
        .filter((p) => p.date === date)
        .sort((a, b) => a.position - b.position);
      this.days.set(date, list.length ? list : EMPTY);
    }
    return this.days.get(date)!;
  };

  get = (id: string) => this.pages.get(id);

  state = (): SaveState => {
    if (this.problem) return this.problem.state;
    return this.dirty.size || this.inflight.size ? "saving" : "saved";
  };

  message = () => this.problem?.message ?? "";

  private emit() {
    this.days.clear();
    this.listeners.forEach((fn) => fn());
  }

  // ── loading ──────────────────────────────────────────────────────────────
  async load(date: string) {
    const started = this.tick;
    const { user, pages, can_manage } = await getDay(date);
    this.canManage = can_manage;
    if (this.user === null) {
      this.user = user;
      this.takeDrafts();
    }
    const untouched = (id: string) =>
      !this.dirty.has(id) && !this.inflight.has(id) && (this.changed.get(id) ?? 0) <= started;

    const onServer = new Set(pages.map((p) => p.id));
    for (const p of this.day(date)) {
      const gone = p.rev && !onServer.has(p.id); // deleted on another device
      const placeholder = !p.rev && isBlank(p) && p.position === 0 && pages.length > 0;
      if ((gone || placeholder) && untouched(p.id)) this.pages.delete(p.id);
    }
    for (const p of pages) {
      if (this.deleted.has(p.id) || !untouched(p.id)) continue;
      const known = this.pages.get(p.id);
      // changed on another device: undoing older steps here would wipe that out
      if (known && known.rev !== p.rev) this.steps.delete(date);
      this.pages.set(p.id, { ...p, texts: p.texts ?? [] });
    }
    this.emit();
  }

  /** Pages written here earlier that never reached the server. */
  private takeDrafts() {
    const prefix = `${PREFIX}${this.user}:`;
    const keys = Object.keys(localStorage).filter((k) => k.startsWith(prefix));
    for (const key of keys) {
      try {
        const { page, token } = JSON.parse(localStorage.getItem(key)!) as Draft;
        if (this.dirty.has(page.id)) continue; // already edited in this tab
        this.pages.set(page.id, { ...page, texts: page.texts ?? [] }); // drafts from before text boxes
        this.tokens.set(page.id, token);
        this.markDirty(page.id, 0);
      } catch {
        localStorage.removeItem(key);
      }
    }
  }

  // ── changing ─────────────────────────────────────────────────────────────
  update(id: string, patch: Content) {
    const page = this.pages.get(id);
    if (!page) return;
    if (this.recording) {
      const seen = this.recording.get(id);
      const before = Object.fromEntries(Object.keys(patch).map((k) => [k, page[k as keyof Page]]));
      this.recording.set(id, {
        before: { ...before, ...seen?.before },
        after: { ...seen?.after, ...patch },
      });
    }
    const next = { ...page, ...patch };
    this.pages.set(id, next);
    // an empty new page is not worth saving
    if (next.rev || this.dirty.has(id) || this.inflight.has(id) || !isBlank(next)) this.markDirty(id);
    this.emit();
  }

  // ── undo and redo ────────────────────────────────────────────────────────
  /**
   * Runs `fn` as one step of undo. Steps with the same non-empty key that follow
   * each other quickly, such as typed letters, become one step.
   */
  act(key: string, pageId: string, fn: () => void) {
    const page = this.pages.get(pageId);
    if (!page) return;
    this.recording = new Map();
    fn();
    const changes = this.recording;
    this.recording = null;
    if (!changes.size) return;

    let day = this.steps.get(page.date);
    if (!day) this.steps.set(page.date, (day = { undo: [], redo: [] }));
    day.redo = [];
    const now = Date.now();
    const last = day.undo.at(-1);
    if (key && last?.key === key && now - last.at < 1000 && now - last.started < 4000) {
      last.at = now;
      changes.forEach((c, id) => {
        const old = last.changes.get(id);
        last.changes.set(id, {
          before: { ...c.before, ...old?.before },
          after: { ...old?.after, ...c.after },
        });
      });
    } else {
      day.undo.push({ key, started: now, at: now, page: pageId, changes });
      if (day.undo.length > 200) day.undo.shift();
    }
    this.emit();
  }

  canUndo = (date: string) => !!this.steps.get(date)?.undo.length;
  canRedo = (date: string) => !!this.steps.get(date)?.redo.length;

  /** Steps back (or forward) and returns the page it happened on. */
  travel(date: string, way: "undo" | "redo"): string | null {
    const day = this.steps.get(date);
    let step: Step | undefined;
    while (day && (step = day[way].pop())) {
      let done = false;
      step.changes.forEach((c, id) => {
        if (!this.pages.has(id)) return; // deleted since
        this.update(id, way === "undo" ? c.before : c.after);
        done = true;
      });
      if (!done) continue;
      step.key = ""; // typing from here on starts a new step
      const top = day.undo.at(-1);
      if (top) top.key = "";
      day[way === "undo" ? "redo" : "undo"].push(step);
      this.emit();
      return this.pages.has(step.page) ? step.page : null;
    }
    this.emit();
    return null;
  }

  addPage(date: string, ruled: boolean, content: Partial<Page> = {}): Page {
    const last = this.day(date).at(-1);
    const page: Page = {
      id: newId(), date, position: last ? last.position + 1 : 0, ruled,
      text: "", strokes: [], stickers: [], texts: [], rev: null, ...content,
    };
    this.pages.set(page.id, page);
    if (!isBlank(page)) this.markDirty(page.id);
    this.emit();
    return page;
  }

  async removePage(id: string) {
    const page = this.pages.get(id);
    if (!page) return;
    clearTimeout(this.timers.get(id));
    await this.inflight.get(id);
    // rev can still be null after a save whose answer got lost, so always tell the server
    if (page.rev || this.pages.get(id)?.rev || this.tokens.has(id)) await deletePage(id);
    this.deleted.add(id);
    this.dirty.delete(id);
    this.tokens.delete(id);
    this.pages.delete(id);
    this.dropDraft(id);
    this.emit();
  }

  private markDirty(id: string, delay = 1000) {
    this.dirty.add(id);
    this.changed.set(id, ++this.tick);
    if (!this.tokens.has(id)) this.tokens.set(id, newId());
    if (!this.draftTimers.has(id)) {
      this.draftTimers.set(id, setTimeout(() => this.writeDraft(id), 400));
    }
    this.schedule(id, delay);
  }

  // ── drafts ───────────────────────────────────────────────────────────────
  private key = (id: string) => `${PREFIX}${this.user}:${id}`;

  private writeDraft(id: string) {
    clearTimeout(this.draftTimers.get(id));
    this.draftTimers.delete(id);
    const page = this.pages.get(id);
    const token = this.tokens.get(id);
    if (!page || !token || this.user === null) return;
    try {
      localStorage.setItem(this.key(id), JSON.stringify({ page, token } satisfies Draft));
    } catch {
      // storage full or blocked: the save to the server still goes ahead
    }
  }

  private dropDraft(id: string) {
    clearTimeout(this.draftTimers.get(id));
    this.draftTimers.delete(id);
    try {
      localStorage.removeItem(this.key(id));
    } catch {}
  }

  // ── saving ───────────────────────────────────────────────────────────────
  private schedule(id: string, delay: number) {
    clearTimeout(this.timers.get(id));
    this.timers.set(id, setTimeout(() => this.push(id), delay));
  }

  /** Save now: leaving the page, back online, or the Try again button. */
  flush = () => {
    this.dirty.forEach((id) => {
      this.writeDraft(id);
      this.schedule(id, 0);
    });
  };

  private push(id: string) {
    if (this.inflight.has(id) || !this.dirty.has(id)) return; // push() runs again after the current one
    const page = this.pages.get(id);
    if (!page) return;
    this.dirty.delete(id);
    this.writeDraft(id);
    const job = this.save(page, this.tokens.get(id)!).finally(() => {
      this.inflight.delete(id);
      if (this.dirty.has(id)) {
        if (this.problem?.state === "offline") {
          this.schedule(id, this.retryDelay);
          this.retryDelay = Math.min(this.retryDelay * 2, 60_000);
        } else if (!this.problem) this.schedule(id, 600);
      }
      this.emit();
    });
    this.inflight.set(id, job);
    this.emit();
  }

  private async save(page: Page, token: string) {
    const { id } = page;
    try {
      const { rev } = await putPage(page, token);
      this.confirm(id, rev);
      this.problem = null;
      this.retryDelay = 4000;
      this.onSaved(page);
    } catch (e) {
      const err = e instanceof ApiError ? e : new ApiError(String(e), 0);
      if (err.status === 409) {
        this.problem = null;
        this.keepBoth(id, (err.body as { current: Page }).current);
        return;
      }
      this.dirty.add(id); // same token next time, so a lost answer is recognised
      this.problem = {
        state: err.status === 401 ? "signedout" : err.status === 0 || err.status >= 500 ? "offline" : "error",
        message: err.message,
      };
    }
  }

  private confirm(id: string, rev: string) {
    const now = this.pages.get(id);
    if (!now) return;
    this.changed.set(id, ++this.tick);
    this.pages.set(id, { ...now, rev });
    if (this.dirty.has(id)) {
      this.tokens.set(id, newId()); // typed on while saving
      this.writeDraft(id);
    } else {
      this.tokens.delete(id);
      this.dropDraft(id);
    }
  }

  private keepBoth(id: string, server: Page) {
    const mine = this.pages.get(id);
    this.dirty.delete(id);
    this.tokens.delete(id);
    this.dropDraft(id);
    this.changed.set(id, ++this.tick);
    this.pages.set(id, server);
    this.days.clear();
    if (!mine) return;
    this.steps.delete(mine.date); // they belong to the version that is replaced
    const { ruled, text, strokes, stickers, texts } = mine;
    const same = JSON.stringify([ruled, text, strokes, stickers, texts]) ===
      JSON.stringify([server.ruled, server.text, server.strokes, server.stickers, server.texts]);
    if (same || isBlank(mine)) return;
    this.onConflict(id, this.addPage(mine.date, ruled, { text, strokes, stickers, texts }));
  }
}
