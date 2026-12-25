// app/diary/Sheet.tsx - toolbar and one page of paper
"use client";

import {
  useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore,
  type ChangeEvent, type ClipboardEvent, type KeyboardEvent, type MouseEvent,
} from "react";
import { uploadImage, type Page, type Sticker, type TextBox } from "./api";
import Doodle from "./Doodle";
import Icon from "./Icon";
import { FloatingText, Picture, onLines } from "./Items";
import {
  FONT, INKS, LINE, MARGIN, PAPER_H, PAPER_W, PENS, TOP,
  clamp, cutPoint, longDate, monthYear, round, toDate, weekday,
} from "./paper";
import { newId, type DiaryStore } from "./store";

type Tool = "write" | "text" | "draw" | "erase";
const TOOLS: { id: Tool; label: string }[] = [
  { id: "write", label: "Write" },
  { id: "text", label: "Text" },
  { id: "draw", label: "Draw" },
  { id: "erase", label: "Erase" },
];
const TEXT_INKS = INKS.slice(0, 5); // no highlighter: it can't be read
const no = () => false;
const keepFocus = (e: MouseEvent) => e.preventDefault(); // the phone keyboard stays open

type Props = {
  store: DiaryStore;
  page: Page;
  pages: Page[];
  onOpen: (id: string) => void;
  onNotice: (text: string) => void;
  onRuled: (ruled: boolean) => void;
};

export default function Sheet({ store, page, pages, onOpen, onNotice, onRuled }: Props) {
  const [tool, setTool] = useState<Tool>("write");
  const [ink, setInk] = useState(INKS[0].c);
  const [pen, setPen] = useState(PENS[0].w);
  const [selected, setSelected] = useState<string | null>(null); // picture or text box
  const [editing, setEditing] = useState<string | null>(null); // text box
  const [draft, setDraft] = useState<TextBox | null>(null); // new text box, nothing typed yet
  const [uploading, setUploading] = useState(false);
  const [scale, setScale] = useState(0);
  const canUndo = useSyncExternalStore(store.subscribe, () => store.canUndo(page.date), no);
  const canRedo = useSyncExternalStore(store.subscribe, () => store.canRedo(page.date), no);

  const frame = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const measure = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const caret = useRef<{ id: string; at: number } | null>(null);
  const marked = useRef<[number, number] | null>(null); // text selected when Text was pressed
  const composing = useRef(false);

  // the paper is as wide as the screen allows, up to 760 px
  useLayoutEffect(() => {
    const el = frame.current!;
    const fit = () => setScale(Math.min(760, el.clientWidth) / PAPER_W);
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const letGo = () => {
    setSelected(null);
    setEditing(null);
    setDraft(null);
  };
  useEffect(letGo, [page.id]);

  /** Every change to this page goes through here, so that it can be undone. */
  const change = (patch: Parameters<DiaryStore["update"]>[1], key = "") =>
    store.act(key && `${key}:${page.id}`, page.id, () => store.update(page.id, patch));

  // ── undo and redo ────────────────────────────────────────────────────────
  const travel = useCallback(
    (way: "undo" | "redo") => {
      const id = store.travel(page.date, way);
      if (!id) return;
      setDraft(null);
      const now = store.get(id)!;
      // put the cursor where the text changed
      if (document.activeElement === area.current && (id !== page.id || now.text !== page.text)) {
        const old = id === page.id ? page.text : "";
        let same = 0;
        while (same < Math.min(old.length, now.text.length) && old.at(-1 - same) === now.text.at(-1 - same)) same++;
        caret.current = { id, at: now.text.length - same };
      }
      onOpen(id);
    },
    [store, page, onOpen],
  );

  useEffect(() => {
    const elsewhere = (t: EventTarget | null) => t instanceof Element && !!t.closest(".dy-side, dialog");
    const key = (e: globalThis.KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || elsewhere(e.target)) return;
      const k = e.key.toLowerCase();
      if (k !== "z" && k !== "y") return;
      e.preventDefault();
      travel(k === "y" || e.shiftKey ? "redo" : "undo");
    };
    // undo from the right-click menu, or by shaking an iPhone
    const input = (e: InputEvent) => {
      if (elsewhere(e.target) || !/^history(Undo|Redo)$/.test(e.inputType)) return;
      e.preventDefault();
      travel(e.inputType === "historyUndo" ? "undo" : "redo");
    };
    document.addEventListener("keydown", key);
    document.addEventListener("beforeinput", input);
    return () => {
      document.removeEventListener("keydown", key);
      document.removeEventListener("beforeinput", input);
    };
  }, [travel]);

  // ── writing on the page ──────────────────────────────────────────────────
  useLayoutEffect(() => {
    if (caret.current?.id !== page.id) return;
    const { at } = caret.current;
    caret.current = null;
    area.current!.focus({ preventScroll: true });
    area.current!.setSelectionRange(at, at);
  });

  /** Puts text on the page. What doesn't fit goes on to the next page, and so on. */
  const setText = (text: string, at: number) => {
    let list = pages;
    let i = list.findIndex((p) => p.id === page.id);
    let cursor: number | null = at;
    for (;;) {
      const now = list[i];
      const cut = cutPoint(measure.current!, text);
      const head = cut === null ? text : text.slice(0, cut);
      const tail = cut === null ? "" : text.slice(cut);
      if (now.text !== head) store.update(now.id, { text: head });

      const moves = cut !== null && cursor !== null && cursor >= cut;
      if (cursor !== null && !moves) {
        if (cut !== null) caret.current = { id: now.id, at: cursor };
        cursor = null;
      }
      if (cut === null || (!tail && !moves)) return;

      if (!list[i + 1]) list = [...list, store.addPage(page.date, page.ruled)];
      const next = list[++i];
      if (moves) {
        cursor = cursor! - cut;
        caret.current = { id: next.id, at: cursor };
        onOpen(next.id);
      }
      if (!tail) return;
      text = tail + (next.text && !/\s$/.test(tail) ? "\n" : "") + next.text;
    }
  };
  const typeText = (text: string, at: number) =>
    store.act(`text:${page.id}`, page.id, () => setText(text, at));

  const typed = (e: ChangeEvent<HTMLTextAreaElement>) => {
    // Phone keyboards build a word step by step. Moving text to another page
    // in the middle of that would garble it, so wait until the word is done.
    if (composing.current) change({ text: e.target.value }, "text");
    else typeText(e.target.value, e.target.selectionStart);
  };

  const keyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const el = e.currentTarget;
    const i = pages.indexOf(page);
    if (e.key === "Backspace" && i > 0 && el.selectionStart === 0 && el.selectionEnd === 0) {
      e.preventDefault();
      caret.current = { id: pages[i - 1].id, at: pages[i - 1].text.length };
      onOpen(pages[i - 1].id);
    }
  };

  // ── text boxes ───────────────────────────────────────────────────────────
  const texts = draft && !page.texts.some((t) => t.id === draft.id) ? [...page.texts, draft] : page.texts;
  const current = texts.find((t) => t.id === selected);

  const setBox = (box: TextBox, key = "") => {
    if (page.texts.some((t) => t.id === box.id)) {
      change({ texts: page.texts.map((t) => (t.id === box.id ? box : t)) }, key);
    } else if (box.t) change({ texts: [...page.texts, box] }, key);
    else setDraft(box); // still empty: nothing to save or undo
  };
  const removeBox = (id: string) => {
    if (page.texts.some((t) => t.id === id)) change({ texts: page.texts.filter((t) => t.id !== id) });
    letGo();
  };
  const doneBox = (id: string) => {
    setEditing((e) => (e === id ? null : e));
    const box = store.get(page.id)?.texts.find((t) => t.id === id);
    if (!box || !box.t.trim()) removeBox(id); // left empty
  };

  const newBox = (x: number, y: number): TextBox => {
    const w = 200;
    const box = { id: newId(), x: round(clamp(x, 4, PAPER_W - w - 4)), y: round(y), w, r: 0, s: FONT, c: TEXT_INKS[0].c, line: false, t: "" };
    const near = TEXT_INKS.find((i) => i.c === ink);
    return near ? { ...box, c: near.c } : box;
  };

  const placeBox = (e: MouseEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    const box = newBox((e.clientX - r.left) / scale, (e.clientY - r.top) / scale - LINE / 2);
    setDraft(box);
    setSelected(box.id);
    setEditing(box.id);
    setTool("write");
  };

  /** Lifts selected writing off the page into a text box at the same place. */
  const liftText = ([from, to]: [number, number]) => {
    const t = page.text.slice(from, to).replace(/^\s+|\s+$/g, "");
    if (!t) return false;
    const m = measure.current!;
    m.style.height = "0"; // so that scrollHeight is the height of the text alone
    m.value = page.text.slice(0, from) + "x";
    const row = Math.round(m.scrollHeight / LINE) - 1;
    m.style.height = "";
    const box: TextBox = onLines({
      id: newId(), x: MARGIN, y: TOP + row * LINE, w: PAPER_W - 2 * MARGIN, r: 0, s: FONT, c: TEXT_INKS[0].c, line: true, t,
    });
    change({ text: page.text.slice(0, from) + page.text.slice(to), texts: [...page.texts, box] });
    setTool("write");
    setSelected(box.id);
    return true;
  };

  // ── pictures ─────────────────────────────────────────────────────────────
  const setPicture = (old: Sticker, next: Sticker | null) =>
    change({ stickers: page.stickers.flatMap((s) => (s.image !== old.image ? s : (next ?? []))) }, next ? `picture:${old.image}` : "");

  const addPictures = async (files: File[]) => {
    setUploading(true);
    try {
      for (const file of files) {
        const { id, ratio } = await uploadImage(file);
        const target = store.get(page.id);
        if (!target) return;
        const n = target.stickers.length;
        const w = ratio > 1.3 ? 150 : 210;
        const sticker = {
          image: id,
          w,
          h: Math.round(w * ratio),
          x: (PAPER_W - w) / 2 + ((n * 17) % 60) - 20,
          y: 130 + ((n * 41) % 160),
          r: n % 2 ? 2 : -2,
        };
        store.act("", page.id, () => store.update(page.id, { stickers: [...target.stickers, sticker] }));
        setTool("write");
        setSelected(id);
      }
    } catch (e) {
      onNotice(`The picture was not added. ${(e as Error).message}`);
    } finally {
      setUploading(false);
    }
  };

  const pick = (e: ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = ""; // so the same photo can be picked again
    if (files.length) addPictures(files);
  };

  const paste = (e: ClipboardEvent) => {
    const files = [...e.clipboardData.files].filter((f) => f.type.startsWith("image/"));
    if (!files.length || e.clipboardData.getData("text/plain")) return;
    e.preventDefault();
    addPictures(files);
  };

  // ── tools ────────────────────────────────────────────────────────────────
  const choose = (t: Tool) => {
    const range = marked.current;
    marked.current = null;
    if (t === "text" && range && liftText(range)) return;
    setTool(t);
    letGo();
    if (t === "write") area.current?.focus({ preventScroll: true });
    else (document.activeElement as HTMLElement | null)?.blur(); // hides the phone keyboard
  };

  const number = pages.indexOf(page) + 1;
  const drawing = tool === "draw" || tool === "erase";
  const common = (id: string) => ({
    scale,
    enabled: tool === "write",
    selected: tool === "write" && selected === id,
    onSelect: () => { setSelected(id); setEditing((e) => (e === id ? e : null)); },
    onLeave: letGo,
  });

  return (
    <div className="dy-sheet">
      <div className="dy-tools" role="toolbar" aria-label="Page tools">
        <div className="dy-tools-row">
          {TOOLS.map((t) => (
            <button key={t.id} type="button" className="dy-tool" aria-pressed={tool === t.id}
              onPointerDown={() => {
                const el = area.current!;
                marked.current = document.activeElement === el && el.selectionStart !== el.selectionEnd
                  ? [el.selectionStart, el.selectionEnd] : null;
              }}
              onClick={() => choose(t.id)}>
              <Icon name={t.id} />
              {t.label}
            </button>
          ))}
          <i className="dy-gap" />
          <button type="button" className="dy-tool" disabled={uploading} onClick={() => picker.current!.click()}>
            <Icon name="picture" />
            {uploading ? "Adding" : "Picture"}
          </button>
          <button type="button" className="dy-tool" aria-pressed={page.ruled} onMouseDown={keepFocus}
            onClick={() => { change({ ruled: !page.ruled }); onRuled(!page.ruled); }}>
            <Icon name="lines" />
            Lines
          </button>
          <button type="button" className="dy-tool" disabled={!canUndo} title="Undo (Ctrl+Z)" onMouseDown={keepFocus} onClick={() => travel("undo")}>
            <Icon name="undo" />
            Undo
          </button>
          <button type="button" className="dy-tool" disabled={!canRedo} title="Redo (Ctrl+Y)" onMouseDown={keepFocus} onClick={() => travel("redo")}>
            <Icon name="redo" />
            Redo
          </button>
        </div>

        {/* this row is always there, so the paper never jumps under your finger */}
        <div className="dy-tools-row dy-options">
          {drawing ? (
            <>
              {INKS.map((i) => (
                <button key={i.c} type="button" className="dy-ink" aria-label={i.name} title={i.name}
                  aria-pressed={ink === i.c} onClick={() => { setInk(i.c); setTool("draw"); }}>
                  <i style={{ background: i.c }} />
                </button>
              ))}
              <i className="dy-gap" />
              {PENS.map((p) => (
                <button key={p.w} type="button" className="dy-ink" aria-label={`${p.name} pen`} title={p.name}
                  aria-pressed={pen === p.w} onClick={() => { setPen(p.w); setTool("draw"); }}>
                  <i className="dy-dot" style={{ width: p.w + 3, height: p.w + 3 }} />
                </button>
              ))}
            </>
          ) : current ? (
            <>
              <button type="button" className="dy-align" aria-pressed={current.line} onMouseDown={keepFocus}
                onClick={() => setBox(current.line ? { ...current, line: false } : { ...onLines(current), line: true, s: FONT })}>
                <Icon name="lines" size={16} /> Align to lines
              </button>
              <i className="dy-gap" />
              {TEXT_INKS.map((i) => (
                <button key={i.c} type="button" className="dy-ink" aria-label={`${i.name} text`} title={i.name}
                  aria-pressed={current.c === i.c} onMouseDown={keepFocus} onClick={() => setBox({ ...current, c: i.c })}>
                  <i style={{ background: i.c }} />
                </button>
              ))}
              {([["Smaller", 1 / 1.15], ["Larger", 1.15]] as const).map(([name, k]) => (
                <button key={name} type="button" className="dy-size-btn" aria-label={`${name} text`} title={name}
                  onMouseDown={keepFocus}
                  onClick={() => setBox({ ...current, line: false, s: round(clamp(current.s * k, 8, 120)) })}>
                  {k > 1 ? "A+" : "A−"}
                </button>
              ))}
            </>
          ) : (
            <span>
              {tool === "text" ? "Now press the page where the text should go." : "Write on the page, or press a text or picture to move it."}
            </span>
          )}
        </div>
        <input ref={picker} type="file" accept="image/*" multiple hidden onChange={pick} />
      </div>

      <div ref={frame} className="dy-frame">
        <div className="dy-size" style={{ width: PAPER_W * scale, height: PAPER_H * scale }}>
          <div className="dy-paper" style={{ width: PAPER_W, height: PAPER_H, transform: `scale(${scale})` }}
            data-ruled={page.ruled || undefined}>
            <header className="dy-print" data-sunday={toDate(page.date).getDay() === 0 || undefined}>
              <b>{toDate(page.date).getDate()}</b>
              <span>
                <strong>{weekday(page.date)}</strong>
                {monthYear(page.date)}
              </span>
              {pages.length > 1 && <em>{number} / {pages.length}</em>}
            </header>
            <textarea
              ref={area}
              className="dy-text"
              aria-label={`${longDate(page.date)}, page ${number}`}
              placeholder={number === 1 && !texts.length ? "Write about your day" : ""}
              value={page.text}
              onChange={typed}
              onKeyDown={keyDown}
              onPaste={paste}
              onFocus={letGo}
              onCompositionStart={() => { composing.current = true; }}
              onCompositionEnd={(e) => {
                composing.current = false;
                typeText(e.currentTarget.value, e.currentTarget.selectionStart);
              }}
            />
            <textarea ref={measure} className="dy-text dy-measure" aria-hidden="true" tabIndex={-1} readOnly />
            {page.stickers.map((s) => (
              <Picture key={s.image} item={s} {...common(s.image)}
                onChange={(next) => setPicture(s, next)}
                onRemove={() => { setPicture(s, null); letGo(); }} />
            ))}
            {texts.map((t) => (
              <FloatingText key={t.id} item={t} {...common(t.id)}
                editing={editing === t.id}
                onEdit={() => setEditing(t.id)}
                onDone={() => doneBox(t.id)}
                onType={(words) => setBox({ ...t, t: words }, `box:${t.id}`)}
                onChange={(next) => setBox(next, `move:${t.id}`)}
                onRemove={() => removeBox(t.id)} />
            ))}
            {tool === "text" && <div className="dy-place" onClick={placeBox} />}
            {scale > 0 && (
              <Doodle key={page.id} strokes={page.strokes} scale={scale} tool={drawing ? tool : "write"} color={ink} width={pen}
                onChange={(strokes) => change({ strokes })} />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
