"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import type { OutlineModule } from "../api/courseApi";
import { useProgress } from "./useProgress";
import Check from "./Check";

interface Props {
  courseSlug: string;
  modules: OutlineModule[];
  currentSlug: string;
}

function LessonList({ courseSlug, modules, currentSlug }: Props) {
  const { done } = useProgress(courseSlug, modules);
  return (
    <>
      {modules.map((m) => (
        <div key={m.slug} className="crs-nav-module">
          <p className="crs-nav-module-title">{m.title}</p>
          <ol>
            {m.chapters.map((c) => (
              <li key={c.slug}>
                <Link
                  href={`/course/${courseSlug}/${c.slug}`}
                  className="crs-nav-link"
                  aria-current={c.slug === currentSlug ? "page" : undefined}
                >
                  <Check done={done.has(c.slug)} />
                  <span>
                    <span className="crs-nav-num">{c.number}.</span> {c.title}
                    {done.has(c.slug) && <span className="crs-sr"> (completed)</span>}
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </div>
      ))}
    </>
  );
}

/** Lesson list: a side column on wide screens, a folded menu on narrow ones. */
export default function LessonNav(props: Props) {
  const { doneCount, total, percent } = useProgress(props.courseSlug, props.modules);
  const sideRef = useRef<HTMLElement>(null);
  const menuRef = useRef<HTMLDetailsElement>(null);

  // bring the current lesson into view inside the side column, and fold the phone menu again
  useEffect(() => {
    const side = sideRef.current;
    const active = side?.querySelector<HTMLElement>('[aria-current="page"]');
    if (side && active) {
      const offset = active.getBoundingClientRect().top - side.getBoundingClientRect().top;
      side.scrollTop += offset - side.clientHeight / 2;
    }
    if (menuRef.current) menuRef.current.open = false;
  }, [props.currentSlug]);

  const progress = (
    <div className="crs-nav-progress">
      <span>
        {doneCount} of {total} complete
      </span>
      <div className="crs-track">
        <div style={{ width: `${percent}%` }} />
      </div>
    </div>
  );

  return (
    <>
      <nav ref={sideRef} className="crs-side" aria-label="Lessons">
        {progress}
        <LessonList {...props} />
      </nav>
      <details ref={menuRef} className="crs-menu">
        <summary>
          <span>All lessons</span>
          <span className="crs-menu-count">
            {doneCount}/{total} complete
          </span>
        </summary>
        <nav aria-label="Lessons menu">
          <LessonList {...props} />
        </nav>
      </details>
    </>
  );
}
