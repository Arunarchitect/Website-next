// app/modelblog/ui.tsx
// Shared pieces for the blog list, article and editor pages.
"use client";

import { useEffect, useState } from "react";
import type { BlogPost, LanguageCode, LanguageOption } from "./blogapi";

export type Theme = "dark" | "light";

const THEME_KEY = "modelblog-theme";
const BLOG_API = `${(process.env.NEXT_PUBLIC_HOST ?? "").replace(/\/$/, "")}/api/modelblog`;

/**
 * `theme` is null until the reader picks one; the CSS then follows the system.
 * `isDark` is the resolved value, for code that has to branch in JS (the editor).
 */
export function useBlogTheme() {
  const [theme, setTheme] = useState<Theme | null>(null);
  const [systemDark, setSystemDark] = useState(false);

  useEffect(() => {
    try {
      const stored = localStorage.getItem(THEME_KEY);
      if (stored === "dark" || stored === "light") setTheme(stored);
    } catch {
      /* storage unavailable: keep following the system */
    }
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const sync = () => setSystemDark(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);

  const isDark = theme ? theme === "dark" : systemDark;

  function toggleTheme() {
    const next: Theme = isDark ? "light" : "dark";
    setTheme(next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      /* ignore */
    }
  }

  return { theme, isDark, toggleTheme };
}

export function ThemeToggle({ onToggle }: { onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className="mb-icon-btn"
      aria-label="Switch between light and dark"
      title="Switch between light and dark"
    >
      <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
        <circle cx="10" cy="10" r="7.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M10 2.75a7.25 7.25 0 0 1 0 14.5z" fill="currentColor" />
      </svg>
    </button>
  );
}

export function LanguageSwitch({
  language,
  languages,
  onChange,
}: {
  language: LanguageCode;
  languages: LanguageOption[];
  onChange: (language: LanguageCode) => void;
}) {
  if (languages.length <= 1) return null;
  return (
    <div className="mb-segmented" role="group" aria-label="Language">
      {languages.map((l) => (
        <button
          key={l.code}
          type="button"
          lang={l.code}
          aria-pressed={language === l.code}
          onClick={() => onChange(l.code)}
        >
          {l.nativeLabel}
        </button>
      ))}
    </div>
  );
}

export function authorNames(post: BlogPost): string {
  return post.authors.map((a) => a.name).join(", ");
}

/** Keeps " :" and similar from wrapping onto a line of their own. */
export function displayTitle(title: string): string {
  return title.replace(/ ([:;?!])/g, "\u00a0$1");
}

export function isLanguageCode(v: string | null): v is LanguageCode {
  return v === "en" || v === "ml" || v === "hi" || v === "ta";
}

/** True when the signed-in user can edit posts. */
export function useIsBlogAdmin(): boolean {
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    const token = localStorage.getItem("access") ?? "";
    fetch(`${BLOG_API}/admin/authors/`, {
      credentials: "include",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
      .then((res) => setIsAdmin(res.ok))
      .catch(() => setIsAdmin(false));
  }, []);

  return isAdmin;
}
