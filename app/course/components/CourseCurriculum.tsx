"use client";

import { useState } from "react";
import Link from "next/link";
import type { OutlineModule } from "../api/courseApi";
import { useProgress } from "./useProgress";
import Check from "./Check";

interface Props {
  courseSlug: string;
  modules: OutlineModule[];
}

/** Dark strip under the course title: size of the course, progress and the next lesson. */
export function CourseStrip({ courseSlug, modules }: Props) {
  const { doneCount, total, percent, nextUp } = useProgress(courseSlug, modules);
  const target = nextUp ?? modules[0]?.chapters[0];
  const label = doneCount === 0 ? "Start course" : nextUp ? "Continue" : "Review course";

  return (
    <div className="crs-strip">
      <p className="crs-strip-stats">
        <strong>{modules.length}</strong> {modules.length === 1 ? "module" : "modules"}
        <strong>{total}</strong> {total === 1 ? "lesson" : "lessons"}
      </p>
      <div className="crs-strip-progress">
        <span>
          {doneCount} of {total} complete
        </span>
        <span>{percent}%</span>
        <div
          className="crs-track"
          role="progressbar"
          aria-label="Course progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
        >
          <div style={{ width: `${percent}%` }} />
        </div>
      </div>
      {target && (
        <Link href={`/course/${courseSlug}/${target.slug}`} className="crs-btn crs-btn-light">
          <span>
            {label}
            <small>
              {target.number}. {target.title}
            </small>
          </span>
          <span aria-hidden="true">&rarr;</span>
        </Link>
      )}
    </div>
  );
}

export default function CourseCurriculum({ courseSlug, modules }: Props) {
  const { done, doneCount, nextUp, reset } = useProgress(courseSlug, modules);
  // until the learner opens or closes a module, the one with the next lesson is open
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const [confirming, setConfirming] = useState(false);
  const currentModule =
    modules.find((m) => m.chapters.some((c) => c.slug === nextUp?.slug))?.slug ?? modules[0]?.slug;

  return (
    <section className="crs-curriculum" aria-labelledby="curriculum">
      <h2 id="curriculum" className="crs-label">
        Curriculum
      </h2>

      {modules.map((m) => {
        const isOpen = toggled[m.slug] ?? m.slug === currentModule;
        const finished = m.chapters.filter((c) => done.has(c.slug)).length;
        const panelId = `module-${m.slug}`;
        return (
          <div key={m.slug} className="crs-module">
            <h3>
              <button
                type="button"
                aria-expanded={isOpen}
                aria-controls={panelId}
                onClick={() => setToggled((t) => ({ ...t, [m.slug]: !isOpen }))}
              >
                <Check done={m.chapters.length > 0 && finished === m.chapters.length} />
                <span className="crs-module-text">
                  {m.title}
                  <small>
                    {finished} of {m.chapters.length} complete
                  </small>
                </span>
                <svg className="crs-chevron" width="16" height="16" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                  <path d="M3 5.5L7 9.5L11 5.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            </h3>
            <ol id={panelId} hidden={!isOpen}>
              {m.chapters.map((c) => (
                <li key={c.slug}>
                  <Link
                    href={`/course/${courseSlug}/${c.slug}`}
                    className={`crs-lesson${done.has(c.slug) ? " done" : ""}`}
                  >
                    <Check done={done.has(c.slug)} />
                    <span className="crs-lesson-text">
                      <span className="crs-lesson-title">
                        {c.number}. {c.title}
                        {done.has(c.slug) && <span className="crs-sr"> (completed)</span>}
                      </span>
                      <span className="crs-lesson-desc">{c.description}</span>
                    </span>
                    {(c.minutes || c.hasVideo) && (
                      <span className="crs-lesson-meta">
                        {c.hasVideo && <span>Video</span>}
                        {c.minutes && <span>{c.minutes} min</span>}
                      </span>
                    )}
                  </Link>
                </li>
              ))}
            </ol>
          </div>
        );
      })}

      {doneCount > 0 && (
        <p className="crs-reset">
          {confirming ? (
            <>
              Clear all progress?{" "}
              <button
                type="button"
                onClick={() => {
                  reset();
                  setConfirming(false);
                }}
              >
                Yes, clear it
              </button>{" "}
              <button type="button" onClick={() => setConfirming(false)}>
                Keep it
              </button>
            </>
          ) : (
            <button type="button" onClick={() => setConfirming(true)}>
              Reset progress
            </button>
          )}
        </p>
      )}
    </section>
  );
}
