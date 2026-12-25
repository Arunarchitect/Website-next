// app/diary/Search.tsx
"use client";

import { memo, useEffect, useRef, useState } from "react";
import { search, type Found, type SearchQuery } from "./api";
import { shortDate } from "./paper";

const NONE: SearchQuery = { q: "", from: "", to: "", has: "" };

/** Marks the searched words inside the text. */
function Marked({ text, q }: { text: string; q: string }) {
  const words = q.split(/\s+/).filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!words.length) return text;
  return text
    .split(new RegExp(`(${words.join("|")})`, "gi"))
    .map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part));
}

function Search({ onOpen }: { onOpen: (date: string, id: string) => void }) {
  const [query, setQuery] = useState(NONE);
  const [found, setFound] = useState<{ results: Found[]; more: boolean } | null>(null);
  const [error, setError] = useState("");
  const running = useRef<AbortController | null>(null);

  const active = !!(query.q.trim() || query.from || query.to || query.has);

  const run = async (offset: number) => {
    running.current?.abort();
    const job = (running.current = new AbortController());
    try {
      const res = await search({ ...query, q: query.q.trim() }, offset, job.signal);
      if (job.signal.aborted) return;
      setError("");
      setFound((old) => ({ ...res, results: offset && old ? [...old.results, ...res.results] : res.results }));
    } catch (e) {
      if (!job.signal.aborted) setError((e as Error).message);
    }
  };

  useEffect(() => {
    if (!active) {
      running.current?.abort();
      setFound(null);
      setError("");
      return;
    }
    const t = setTimeout(() => run(0), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  const set = (patch: Partial<SearchQuery>) => setQuery((old) => ({ ...old, ...patch }));

  return (
    <section className="dy-search" aria-label="Search">
      <input type="search" className="dy-search-q" placeholder="Search your diary" aria-label="Words to find"
        value={query.q} onChange={(e) => set({ q: e.target.value })} />
      <div className="dy-search-row">
        <label className="dy-field">
          From
          <input type="date" value={query.from} max={query.to || undefined}
            onChange={(e) => set({ from: e.target.value })} />
        </label>
        <label className="dy-field">
          To
          <input type="date" value={query.to} min={query.from || undefined}
            onChange={(e) => set({ to: e.target.value })} />
        </label>
      </div>
      <label className="dy-field">
        Show
        <select value={query.has} onChange={(e) => set({ has: e.target.value })}>
          <option value="">All pages</option>
          <option value="pictures">Pages with pictures</option>
          <option value="drawings">Pages with drawings</option>
        </select>
      </label>
      {active && (
        <button type="button" className="dy-link" onClick={() => setQuery(NONE)}>Clear search</button>
      )}

      <div aria-live="polite">
        {error && <p className="dy-note">{error}</p>}
        {found && !error && !found.results.length && (
          <p className="dy-note">Nothing found. Try fewer words or a wider date range.</p>
        )}
      </div>
      {found && (
        <ul className="dy-results">
          {found.results.map((r) => (
            <li key={r.id}>
              <button type="button" onClick={() => onOpen(r.date, r.id)}>
                <strong>{shortDate(r.date)}</strong>
                <span>{r.snippet ? <Marked text={r.snippet} q={query.q} /> : "No text on this page"}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {found?.more && (
        <button type="button" className="dy-btn" onClick={() => run(found.results.length)}>Show more</button>
      )}
    </section>
  );
}

export default memo(Search);
