// app/diary/page.tsx
import type { Metadata } from "next";
import localFont from "next/font/local";
import RequireAuth from "@/components/utils/RequireAuth";
import DiaryApp from "./DiaryApp";
import "./diary.css";

// The same font on every device, so lines break at the same word everywhere.
const latin = localFont({
  src: "../fonts/anek-latin-latin-wght-normal.woff2",
  weight: "100 800",
  display: "swap",
  adjustFontFallback: false,
  variable: "--dy-latin",
});
// Downloaded only when a page has Malayalam on it.
const malayalam = localFont({
  src: "../fonts/anek-malayalam-malayalam-wght-normal.woff2",
  weight: "100 800",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  variable: "--dy-malayalam",
});

export const metadata: Metadata = {
  title: "Diary",
  robots: { index: false },
};

export default function DiaryPage() {
  return (
    <RequireAuth>
      <div className={`dy ${latin.variable} ${malayalam.variable}`}>
        <DiaryApp />
      </div>
    </RequireAuth>
  );
}
