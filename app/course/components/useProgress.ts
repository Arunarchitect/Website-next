"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import type { OutlineModule } from "../api/courseApi";

/**
 * Lesson progress, kept in this browser (localStorage), so it works without a login or backend.
 * If the API also reports a lesson as completed, that counts until the learner changes it here.
 */

const KEY = "modelflick-course-progress:";
const EVENT = "modelflick-course-progress";

// Used when the browser blocks localStorage: progress then lasts until the page is reloaded.
const memory = new Map<string, string>();

function read(key: string): string {
  try {
    return window.localStorage.getItem(key) ?? memory.get(key) ?? "{}";
  } catch {
    return memory.get(key) ?? "{}";
  }
}

function write(key: string, value: string) {
  memory.set(key, value);
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // storage blocked or full: the in-memory copy is used
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange); // other tabs
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function parse(raw: string): Record<string, boolean> {
  try {
    const value = JSON.parse(raw);
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

export function useProgress(courseSlug: string, modules: OutlineModule[]) {
  const key = KEY + courseSlug;
  const raw = useSyncExternalStore(
    subscribe,
    () => read(key),
    () => "{}"
  );

  const chapters = useMemo(() => modules.flatMap((m) => m.chapters), [modules]);
  const done = useMemo(() => {
    const saved = parse(raw);
    return new Set(chapters.filter((c) => saved[c.slug] ?? c.completed).map((c) => c.slug));
  }, [raw, chapters]);

  const setDone = useCallback(
    (chapterSlug: string, value: boolean) =>
      write(key, JSON.stringify({ ...parse(read(key)), [chapterSlug]: value })),
    [key]
  );
  const reset = useCallback(
    () => write(key, JSON.stringify(Object.fromEntries(chapters.map((c) => [c.slug, false])))),
    [key, chapters]
  );

  return {
    done,
    doneCount: done.size,
    total: chapters.length,
    percent: chapters.length ? Math.round((done.size / chapters.length) * 100) : 0,
    /** First lesson that is not completed yet */
    nextUp: chapters.find((c) => !done.has(c.slug)),
    setDone,
    reset,
  };
}
