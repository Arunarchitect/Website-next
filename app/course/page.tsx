import Link from "next/link";
import { spaceGrotesk as display, ibmPlexMono as mono } from "@/lib/fonts";
import { getCourses, totalChapterCount } from "./api/courseApi";
import SmartImage from "./components/SmartImage";
import CertificateVerifier from "./components/CertificateVerifier";

export const metadata = { title: "Courses", description: "openBIM and architecture courses by Modelflick." };

// always ask the API again, so newly published courses show up
export const dynamic = "force-dynamic";

export default async function CoursesPage() {
  const courses = await getCourses();

  return (
    <div className={`${display.variable} ${mono.variable} courses-page`}>
      <style>{`
        /* Prevent sideways scroll from 100vw (scrollbar width) while this page is mounted */
        body:has(.courses-page) { overflow-x: clip; }

        .courses-page {
          --paper: #F7F5EF;
          --ink: #1E1E1A;
          --blue: #2C5F8A;
          --blue-deep: #17324A;
          --slate: #5F5C54;
          --line: #DFDACB;

          /* Break out of layout.tsx wrapper (max-w-7xl + my-8) */
          width: 100vw;
          margin-left: calc(50% - 50vw);
          margin-top: -2rem;
          margin-bottom: -2rem;
          box-sizing: border-box;

          min-height: 80vh;
          background: var(--paper);
          color: var(--ink);
        }
        .courses-inner {
          width: 100%;
          max-width: 1400px;
          margin: 0 auto;
          padding: 40px clamp(20px, 4vw, 64px) 80px;
          box-sizing: border-box;
        }
        .courses-header-row {
          display: grid;
          grid-template-columns: 1.4fr 1fr;
          gap: clamp(24px, 4vw, 56px);
          align-items: start;
          margin-bottom: 40px;
          padding-bottom: 32px;
          border-bottom: 1px solid var(--line);
        }
        @media (max-width: 780px) {
          .courses-header-row {
            grid-template-columns: 1fr;
            gap: 20px;
          }
        }
        .courses-title {
          font-family: var(--font-display), sans-serif;
          font-weight: 700;
          font-size: clamp(2.2rem, 4.6vw, 3.4rem);
          line-height: 1.08;
          letter-spacing: -0.03em;
          margin: 0 0 8px;
        }
        .courses-sub {
          font-size: 1.05rem;
          color: var(--slate);
          margin: 0 0 18px;
          line-height: 1.55;
        }
        .courses-oss {
          font-size: 14px;
          color: var(--ink);
          margin: 0;
          line-height: 1.6;
          padding-left: 14px;
          border-left: 2px solid var(--blue);
          max-width: 620px;
        }
        .courses-grid {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(min(300px, 100%), 420px));
          gap: 28px;
        }
        .course-card {
          display: block;
          text-decoration: none;
          color: inherit;
          border: 1px solid var(--line);
          border-radius: 10px;
          overflow: hidden;
          background: #fff;
          transition: border-color 0.18s ease, transform 0.18s ease, box-shadow 0.18s ease;
        }
        .course-card:hover,
        .course-card:focus-visible {
          border-color: var(--blue);
          transform: translateY(-3px);
          box-shadow: 0 10px 28px rgba(23, 50, 74, 0.12);
          outline: 2px solid transparent;
        }
        .course-card:focus-visible { outline-color: var(--blue); outline-offset: 2px; }
        .course-thumb-img { width: 100%; height: 100%; object-fit: cover; display: block; }
        .course-thumb {
          position: relative;
          aspect-ratio: 16 / 10;
          background-color: #EEF3F6;
          background-image:
            linear-gradient(var(--line) 1px, transparent 1px),
            linear-gradient(90deg, var(--line) 1px, transparent 1px);
          background-size: 22px 22px;
          overflow: hidden;
        }
        .course-thumb::before,
        .course-thumb::after {
          content: "";
          position: absolute;
          width: 14px;
          height: 14px;
          border: 1.5px solid var(--blue);
          opacity: 0.55;
        }
        .course-thumb::before { top: 10px; left: 10px; border-right: none; border-bottom: none; }
        .course-thumb::after { bottom: 10px; right: 10px; border-left: none; border-top: none; }
        .course-monogram {
          position: absolute;
          inset: 0;
          display: flex;
          align-items: center;
          justify-content: center;
          font-family: var(--font-display), sans-serif;
          font-weight: 700;
          font-size: 3.4rem;
          letter-spacing: 0.02em;
          color: transparent;
          -webkit-text-stroke: 1.5px var(--blue-deep);
          opacity: 0.8;
          user-select: none;
        }
        .course-body { padding: 18px 20px 20px; }
        .course-title {
          font-family: var(--font-display), sans-serif;
          font-weight: 500;
          font-size: 1.05rem;
          margin: 0 0 6px;
          position: relative;
          display: inline-block;
        }
        .course-title::after {
          content: "";
          position: absolute;
          left: 0;
          bottom: -3px;
          height: 1.5px;
          width: 0;
          background: var(--blue);
          transition: width 0.2s ease;
        }
        .course-card:hover .course-title::after { width: 100%; }
        .course-desc {
          font-size: 0.95rem;
          color: var(--slate);
          line-height: 1.5;
          margin: 0 0 14px;
        }
        .course-meta {
          font-family: var(--font-mono), monospace;
          font-size: 0.82rem;
          color: var(--blue);
          margin: 0;
        }
      `}</style>

      <main className="courses-inner">
        <div className="courses-header-row">
          <div>
            <h1 className="courses-title">Courses</h1>
            <p className="courses-sub">Pick a course to get started.</p>
            <p className="courses-oss">
              Beyond course delivery, Modelflick backs open source initiatives and shares the
              actual workflows behind them — so what you learn here maps to tools you can
              inspect, run, and contribute to yourself.
            </p>
          </div>
          <CertificateVerifier />
        </div>

        {courses.length === 0 && <p>No courses have been published yet.</p>}
        <div className="courses-grid">
          {courses.map((course) => (
            <Link key={course.slug} href={`/course/${course.slug}`} className="course-card">
              <div className="course-thumb">
                <SmartImage
                  src={course.thumbnail}
                  alt=""
                  className="course-thumb-img"
                  fallback={<span className="course-monogram">{course.title.charAt(0)}</span>}
                />
              </div>
              <div className="course-body">
                <h2 className="course-title">{course.title}</h2>
                <p className="course-desc">{course.description}</p>
                <p className="course-meta">
                  {course.modules.length} {course.modules.length === 1 ? "module" : "modules"} &middot;{" "}
                  {totalChapterCount(course)} {totalChapterCount(course) === 1 ? "lesson" : "lessons"}
                </p>
              </div>
            </Link>
          ))}
        </div>
      </main>
    </div>
  );
}