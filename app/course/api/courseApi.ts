import type { Course, Chapter, ContentBlock, InlineRun, Module } from "../types";
import { DEMO_COURSES } from "../data";

/*
 * Courses in ../data are served from the frontend and win over an API course with the same slug.
 * Everything else comes from the Django `opencourse` API.
 * Import this file from server components only: it pulls in the full lesson text.
 */

const API_BASE = process.env.NEXT_PUBLIC_HOST;
const BASE = `${API_BASE}/api/opencourse`;
const TIMEOUT_MS = 5000;

export type ChapterDetail = Chapter & {
  module: { id: number; slug: string; title: string; order: number };
};

async function get<T>(path: string): Promise<T | undefined> {
  if (!API_BASE) throw new Error("NEXT_PUBLIC_HOST is not set, so the course API can't be reached.");
  const res = await fetch(`${BASE}${path}`, { cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (res.status === 404) return undefined;
  if (!res.ok) {
    const body = (await res.text().catch(() => "")).slice(0, 400);
    throw new Error(`opencourse API ${res.status} on ${path}\n${body}`);
  }
  return res.json();
}

const demoCourse = (slug: string) => DEMO_COURSES.find((c) => c.slug === slug);

export async function getCourses(): Promise<Course[]> {
  if (DEMO_COURSES.length === 0) return (await get<Course[]>("/courses/")) ?? [];
  try {
    const remote = (await get<Course[]>("/courses/")) ?? [];
    return [...DEMO_COURSES, ...remote.filter((c) => !demoCourse(c.slug))];
  } catch (e) {
    // the demo must work without a backend
    console.warn("Course API not available, showing the built-in courses only:", (e as Error).message);
    return DEMO_COURSES;
  }
}

export async function getCourseBySlug(slug: string): Promise<Course | undefined> {
  return demoCourse(slug) ?? get<Course>(`/courses/${encodeURIComponent(slug)}/`);
}

/** Full chapter incl. content + references (the outline in Course has neither). */
export async function getChapterContent(
  courseSlug: string,
  chapterSlug: string
): Promise<ChapterDetail | undefined> {
  const demo = demoCourse(courseSlug);
  if (demo) {
    const found = getChapterBySlug(demo, chapterSlug);
    if (!found) return undefined;
    const { id, slug, title, order } = found.courseModule;
    return { ...found.chapter, module: { id, slug, title, order } };
  }
  return get<ChapterDetail>(
    `/courses/${encodeURIComponent(courseSlug)}/chapters/${encodeURIComponent(chapterSlug)}/`
  );
}

/* ---------- pure helpers (work on the outline) ---------- */

export function getAllChapters(course: Course): Chapter[] {
  return [...course.modules]
    .sort((a, b) => a.order - b.order)
    .flatMap((m) => [...m.chapters].sort((a, b) => a.order - b.order));
}

export function getChapterBySlug(
  course: Course,
  chapterSlug: string
): { chapter: Chapter; courseModule: Module } | undefined {
  for (const courseModule of course.modules) {
    const chapter = courseModule.chapters.find((ch) => ch.slug === chapterSlug);
    if (chapter) return { chapter, courseModule };
  }
  return undefined;
}

export function getAdjacentChapters(course: Course, currentChapter: Chapter) {
  const sorted = getAllChapters(course);
  const idx = sorted.findIndex((ch) => ch.slug === currentChapter.slug);
  return {
    prev: idx > 0 ? sorted[idx - 1] : null,
    next: idx >= 0 && idx < sorted.length - 1 ? sorted[idx + 1] : null,
  };
}

export function totalChapterCount(course: Course): number {
  return course.modules.reduce((sum, m) => sum + m.chapters.length, 0);
}

/* ---------- reading time ---------- */

function wordCount(blocks: ContentBlock[]): number {
  const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
  const runs = (list: InlineRun[]) => words(list.map((r) => ("text" in r ? r.text : "")).join(""));
  return blocks.reduce((sum, b) => {
    if (b.type === "heading") return sum + words(b.text);
    if (b.type === "paragraph" || b.type === "callout") return sum + runs(b.runs);
    if (b.type === "list") return sum + b.items.reduce((n, item) => n + runs(item), 0);
    return sum;
  }, 0);
}

/** Minutes to read a chapter at 200 words a minute; undefined if it has no text. */
export function readingMinutes(chapter: Chapter): number | undefined {
  const n = wordCount(chapter.content ?? []);
  return n ? Math.max(1, Math.round(n / 200)) : undefined;
}

/* ---------- outline for client components ---------- */

export interface OutlineChapter {
  slug: string;
  title: string;
  description: string;
  /** Position in the whole course, starting at 1 */
  number: number;
  minutes?: number;
  hasVideo: boolean;
  /** Completed according to the backend (always false for built-in courses) */
  completed: boolean;
}

export interface OutlineModule {
  slug: string;
  title: string;
  chapters: OutlineChapter[];
}

/** Small, text-free version of a course, so lesson text is not sent to the browser twice. */
export function toOutline(course: Course): OutlineModule[] {
  let number = 0;
  return [...course.modules]
    .sort((a, b) => a.order - b.order)
    .map((m) => ({
      slug: m.slug,
      title: m.title,
      chapters: [...m.chapters]
        .sort((a, b) => a.order - b.order)
        .map((ch) => ({
          slug: ch.slug,
          title: ch.title,
          description: ch.description,
          number: ++number,
          minutes: readingMinutes(ch),
          hasVideo: !!ch.video,
          completed: !!ch.completed,
        })),
    }));
}
