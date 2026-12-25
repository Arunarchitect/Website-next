// app/diary/DiaryApp.tsx
"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { ApiError, getMonth, type Page } from "./api";
import Calendar from "./Calendar";
import Icon from "./Icon";
import { dayMonth, isDate, shift, today } from "./paper";
import Search from "./Search";
import Sheet from "./Sheet";
import { DiaryStore, isBlank } from "./store";

const Access = dynamic(() => import("./Access")); // downloaded only when the owner opens it

const RULED = "diary:ruled";
const NONE: Page[] = [];
const noPages = () => NONE;
const never = () => false;
const savedState = () => "saved" as const;

const STATUS = {
  saved: "Saved",
  saving: "Saving",
  offline: "Not saved yet. Kept on this device, trying again.",
  signedout: "Not saved yet. Kept on this device.",
  error: "Not saved.",
};

/** New pages start with or without lines, whichever was used last. */
const ruledByDefault = () => localStorage.getItem(RULED) !== "0";

export default function DiaryApp() {
  const [store] = useState(() => new DiaryStore());
  const [date, setDate] = useState<string>(() => {
    const asked = new URLSearchParams(window.location.search).get("date");
    return isDate(asked) ? asked : today();
  });
  const [open, setOpen] = useState<string | null>(null); // page id
  const [panel, setPanel] = useState<"calendar" | "search" | null>(null); // phones only
  const [month, setMonth] = useState(() => date.slice(0, 7));
  const [marks, setMarks] = useState<Record<string, number>>({});
  const [loadError, setLoadError] = useState("");
  const [denied, setDenied] = useState(false); // this account may not use the diary
  const [access, setAccess] = useState(false); // access settings open
  const [notice, setNotice] = useState("");
  const [deleting, setDeleting] = useState(false);

  const pages = useSyncExternalStore(store.subscribe, () => store.day(date), noPages);
  const state = useSyncExternalStore(store.subscribe, store.state, savedState);
  const canManage = useSyncExternalStore(store.subscribe, () => store.canManage, never);
  const page = pages.find((p) => p.id === open) ?? pages[0];

  // ── loading a day ────────────────────────────────────────────────────────
  const load = useCallback(
    async (quiet = false) => {
      if (!quiet) setLoadError("");
      try {
        await store.load(date);
        if (!store.day(date).length) store.addPage(date, ruledByDefault());
        setLoadError("");
        setDenied(false);
      } catch (e) {
        if (e instanceof ApiError && e.status === 403) setDenied(true);
        else if (!quiet) setLoadError((e as Error).message);
      }
    },
    [store, date],
  );

  useEffect(() => {
    load();
    window.history.replaceState(null, "", date === today() ? "/diary" : `/diary?date=${date}`);
  }, [load, date]);

  useEffect(() => {
    let current = true;
    getMonth(month).then(
      (days) => current && setMarks((old) => ({ ...old, ...days })),
      () => {}, // the calendar still works without its marks
    );
    return () => {
      current = false;
    };
  }, [month]);

  // ── saving ───────────────────────────────────────────────────────────────
  useEffect(() => {
    store.onSaved = (p) => {
      setMarks((old) => {
        const written = store.day(p.date).filter((x) => !isBlank(x)).length;
        return old[p.date] === written ? old : { ...old, [p.date]: written };
      });
    };
    store.onConflict = (original, copy) => {
      setOpen((id) => (id === original || id === null ? copy.id : id));
      setNotice("This page was also changed on another device. Both versions are kept: the one from this device is now the last page.");
    };
    return () => store.flush();
  }, [store]);

  useEffect(() => {
    const visible = () => {
      if (document.visibilityState === "hidden") store.flush();
      else load(true); // pick up what was written on the other device
    };
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("pagehide", store.flush);
    window.addEventListener("online", store.flush);
    return () => {
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("pagehide", store.flush);
      window.removeEventListener("online", store.flush);
    };
  }, [store, load]);

  // ── moving around ────────────────────────────────────────────────────────
  const goTo = useCallback((day: string, id: string | null = null) => {
    setDate(day);
    setOpen(id);
    setMonth(day.slice(0, 7));
    setPanel(null);
  }, []);
  const pickDay = useCallback((day: string) => goTo(day), [goTo]);

  const last = pages.at(-1);
  const addPage = () => {
    if (last) setOpen(isBlank(last) ? last.id : store.addPage(date, last.ruled).id);
  };

  const removePage = async () => {
    if (!page) return;
    if (!isBlank(page) && !window.confirm("Delete this page? This can't be undone.")) return;
    setDeleting(true);
    try {
      const i = pages.indexOf(page);
      await store.removePage(page.id);
      if (!store.day(date).length) store.addPage(date, page.ruled);
      setOpen(store.day(date)[Math.max(0, i - 1)].id);
      const written = store.day(date).filter((x) => !isBlank(x)).length;
      setMarks((old) => ({ ...old, [date]: written }));
    } catch (e) {
      setNotice(`The page was not deleted. ${(e as Error).message}`);
    } finally {
      setDeleting(false);
    }
  };

  const toggle = (name: "calendar" | "search") => setPanel((p) => (p === name ? null : name));

  if (denied) {
    return (
      <div className="dy-empty">
        <h1>The diary is not open to your account</h1>
        <p>Ask the person who runs this site to give you access.</p>
        <button type="button" className="dy-btn" onClick={() => load()}>Check again</button>
      </div>
    );
  }

  return (
    <div className="dy-layout" data-panel={panel ?? undefined}>
      <h1 className="dy-hidden">Diary</h1>
      <div className="dy-bar">
        <button type="button" className="dy-icon" aria-label="Previous day" onClick={() => goTo(shift(date, -1))}>
          <Icon name="left" />
        </button>
        <span className="dy-bar-date">{dayMonth(date)}</span>
        <button type="button" className="dy-icon" aria-label="Next day" onClick={() => goTo(shift(date, 1))}>
          <Icon name="right" />
        </button>
        {date !== today() && (
          <button type="button" className="dy-btn" onClick={() => goTo(today())}>Today</button>
        )}
        <button type="button" className="dy-icon dy-phone" aria-label="Calendar"
          aria-expanded={panel === "calendar"} onClick={() => toggle("calendar")}>
          <Icon name="calendar" />
        </button>
        <button type="button" className="dy-icon dy-phone" aria-label="Search"
          aria-expanded={panel === "search"} onClick={() => toggle("search")}>
          <Icon name="search" />
        </button>
      </div>

      <aside className="dy-side">
        <Calendar date={date} month={month} marks={marks} onMonth={setMonth} onPick={pickDay} />
        <Search onOpen={goTo} />
      </aside>

      <main className="dy-main">
        {state !== "saved" && state !== "saving" && (
          <div className="dy-notice" role="alert">
            <span>{STATUS[state]} {state !== "offline" && store.message()}</span>
            {state === "signedout" ? (
              <Link href="/auth/login">Sign in</Link>
            ) : (
              <button type="button" className="dy-link" onClick={store.flush}>Try again</button>
            )}
          </div>
        )}
        {notice && (
          <div className="dy-notice" role="alert">
            <span>{notice}</span>
            <button type="button" className="dy-link" onClick={() => setNotice("")}>Close</button>
          </div>
        )}
        {page ? (
          <>
            <Sheet store={store} page={page} pages={pages} onOpen={setOpen} onNotice={setNotice}
              onRuled={(on) => localStorage.setItem(RULED, on ? "1" : "0")} />
            <nav className="dy-pages" aria-label="Pages of this day">
              {pages.length > 1 && pages.map((p, i) => (
                <button key={p.id} type="button" className="dy-num" aria-label={`Page ${i + 1}`}
                  aria-current={p === page ? "page" : undefined} onClick={() => setOpen(p.id)}>
                  {i + 1}
                </button>
              ))}
              <button type="button" className="dy-btn" disabled={page === last && isBlank(page)} onClick={addPage}>
                <Icon name="plus" size={16} /> Add page
              </button>
              <span className="dy-status" data-state={state} role="status">
                {state === "saved" || state === "saving" ? STATUS[state] : "Not saved"}
              </span>
              <button type="button" className="dy-icon" aria-label="Delete this page"
                disabled={deleting || (pages.length === 1 && isBlank(page))} onClick={removePage}>
                <Icon name="bin" />
              </button>
            </nav>
            {canManage && (
              <button type="button" className="dy-link" onClick={() => setAccess(true)}>
                Who can use the diary
              </button>
            )}
          </>
        ) : loadError ? (
          <div className="dy-empty">
            <p>This day could not be opened. {loadError}</p>
            <button type="button" className="dy-btn" onClick={() => load()}>Try again</button>
          </div>
        ) : (
          <div className="dy-empty"><p>Opening the page</p></div>
        )}
      </main>
      {access && <Access onClose={() => setAccess(false)} />}
    </div>
  );
}
