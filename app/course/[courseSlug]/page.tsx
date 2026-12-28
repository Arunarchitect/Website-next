import { cache } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { spaceGrotesk as display, ibmPlexMono as mono } from "@/lib/fonts";
import { getCourseBySlug, toOutline } from "../api/courseApi";
import ChapterContent from "../components/ChapterContent";
import CourseCurriculum, { CourseStrip } from "../components/CourseCurriculum";
import type { ContentBlock } from "../types";
import "../course.css";

interface Props {
  params: Promise<{ courseSlug: string }>;
}

const loadCourse = cache(getCourseBySlug);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const course = await loadCourse((await params).courseSlug).catch(() => undefined);
  return course ? { title: course.title, description: course.description } : {};
}

export default async function CourseOverviewPage({ params }: Props) {
  const { courseSlug } = await params;
  const course = await loadCourse(courseSlug);
  if (!course) notFound();

  const modules = toOutline(course);
  const { preface } = course;
  const prefaceBlocks: ContentBlock[] =
    preface?.sections?.flatMap((section): ContentBlock[] => [
      { type: "heading", level: 3, text: section.heading, id: section.id },
      ...section.blocks,
    ]) ?? [];
  const hasPreface = !!preface && (!!preface.title || prefaceBlocks.length > 0);

  return (
    <div className={`${display.variable} ${mono.variable} crs-page`}>
      <main className="crs-inner">
        <Link href="/course" className="crs-back">
          &larr; All courses
        </Link>

        <header>
          <h1 className="crs-title">{course.title}</h1>
          <p className="crs-desc">{course.description}</p>
          <CourseStrip courseSlug={course.slug} modules={modules} />
        </header>

        <div className="crs-overview-grid" style={hasPreface ? undefined : { gridTemplateColumns: "minmax(0, 900px)" }}>
          {hasPreface && (
            <section className="crs-preface" aria-label={preface.eyebrow || "Preface"}>
              <h2 className="crs-preface-title">{preface.title}</h2>
              <p className="crs-preface-intro">{preface.intro}</p>
              {prefaceBlocks.length > 0 && (
                <ChapterContent content={prefaceBlocks} references={preface.references} />
              )}
            </section>
          )}
          <CourseCurriculum courseSlug={course.slug} modules={modules} />
        </div>
      </main>
    </div>
  );
}
