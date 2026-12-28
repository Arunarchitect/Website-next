import type { Chapter, Module, PrefaceSection, Reference } from "../types";
import { collectRefs, parseBlocks } from "./markup";

export interface LessonSource {
  slug: string;
  title: string;
  description: string;
  /** Lesson text, see markup.ts for the format */
  body: string;
  /** Optional: only set these when the files really exist */
  video?: string;
  poster?: string;
}

export interface ModuleSource {
  slug: string;
  title: string;
  lessons: LessonSource[];
}

type Library = Record<string, Omit<Reference, "id">>;

/** Numbers modules and lessons in the order they are written. */
export function buildModules(sources: ModuleSource[], library: Library): Module[] {
  let order = 0;
  return sources.map((m, mi) => ({
    id: mi + 1,
    slug: m.slug,
    title: m.title,
    order: mi + 1,
    chapters: m.lessons.map(({ body, ...lesson }): Chapter => {
      order += 1;
      const content = parseBlocks(body);
      return { id: order, order, ...lesson, content, references: collectRefs(content, library) };
    }),
  }));
}

export function buildPreface(
  sections: { id: string; heading: string; body: string }[],
  library: Library
): { sections: PrefaceSection[]; references: Reference[] } {
  const built = sections.map((s) => ({ id: s.id, heading: s.heading, blocks: parseBlocks(s.body) }));
  return { sections: built, references: collectRefs(built.flatMap((s) => s.blocks), library) };
}
