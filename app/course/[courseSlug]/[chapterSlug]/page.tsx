import { cache } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { spaceGrotesk as display, ibmPlexMono as mono } from "@/lib/fonts";
import VideoPlayer from "../../components/VideoPlayer";
import ChapterContent from "../../components/ChapterContent";
import LessonNav from "../../components/LessonNav";
import CompleteButton from "../../components/CompleteButton";
import OnThisPage from "../../components/OnThisPage";
import {
  getCourseBySlug,
  getChapterBySlug,
  getChapterContent,
  getAdjacentChapters,
  readingMinutes,
  toOutline,
} from "../../api/courseApi";
import "../../course.css";

interface Props {
  params: Promise<{ courseSlug: string; chapterSlug: string }>;
}

const loadCourse = cache(getCourseBySlug);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { courseSlug, chapterSlug } = await params;
  const course = await loadCourse(courseSlug).catch(() => undefined);
  const found = course && getChapterBySlug(course, chapterSlug);
  return found ? { title: `${found.chapter.title} | ${course.title}`, description: found.chapter.description } : {};
}

export default async function ChapterPage({ params }: Props) {
  const { courseSlug, chapterSlug } = await params;

  // outline (nav/progress) + full chapter (video/content/references) in parallel
  const [course, detail] = await Promise.all([
    loadCourse(courseSlug),
    getChapterContent(courseSlug, chapterSlug),
  ]);
  const result = course && getChapterBySlug(course, chapterSlug);
  if (!course || !result) notFound();

  const chapter = { ...result.chapter, ...(detail ?? {}) };
  const { prev, next } = getAdjacentChapters(course, result.chapter);
  const modules = toOutline(course);
  const total = modules.reduce((n, m) => n + m.chapters.length, 0);
  const number = modules.flatMap((m) => m.chapters).find((c) => c.slug === chapterSlug)?.number;
  const minutes = readingMinutes(chapter);
  const content = chapter.content ?? [];
  const toc = content.flatMap((b) =>
    b.type === "heading" && b.level === 2 && b.id ? [{ id: b.id, text: b.text }] : []
  );

  return (
    <div className={`${display.variable} ${mono.variable} crs-page`}>
      <main className="crs-inner">
        <Link href={`/course/${course.slug}`} className="crs-back">
          &larr; {course.title}
        </Link>

        <div className="crs-lesson-layout">
          <LessonNav courseSlug={course.slug} modules={modules} currentSlug={chapter.slug} />

          <article className="crs-article">
            <p className="crs-article-meta">
              Lesson {number} of {total}
              {minutes ? ` · ${minutes} min read` : ""}
            </p>
            <h1 className="crs-title">{chapter.title}</h1>
            <p className="crs-desc">{chapter.description}</p>

            {chapter.video && (
              <div className="crs-media">
                <VideoPlayer src={chapter.video} poster={chapter.poster} subtitles={chapter.subtitles} />
              </div>
            )}
            {content.length > 0 && <ChapterContent content={content} references={chapter.references} />}
            {!chapter.video && content.length === 0 && (
              <p className="crs-empty">This lesson has no content yet.</p>
            )}

            <CompleteButton courseSlug={course.slug} chapterSlug={chapter.slug} modules={modules} />

            <nav className="crs-pager" aria-label="Previous and next lesson">
              {prev && (
                <Link href={`/course/${course.slug}/${prev.slug}`}>
                  <small>&larr; Previous</small>
                  {prev.title}
                </Link>
              )}
              {next ? (
                <Link href={`/course/${course.slug}/${next.slug}`} className="next">
                  <small>Next &rarr;</small>
                  {next.title}
                </Link>
              ) : (
                <Link href={`/course/${course.slug}`} className="next">
                  <small>End of the course &rarr;</small>
                  Back to the overview
                </Link>
              )}
            </nav>
          </article>

          {toc.length > 1 && <OnThisPage key={chapter.slug} items={toc} />}
        </div>
      </main>
    </div>
  );
}
