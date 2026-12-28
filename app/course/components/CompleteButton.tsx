"use client";

import type { OutlineModule } from "../api/courseApi";
import { useProgress } from "./useProgress";
import Check from "./Check";

export default function CompleteButton({
  courseSlug,
  chapterSlug,
  modules,
}: {
  courseSlug: string;
  chapterSlug: string;
  modules: OutlineModule[];
}) {
  const { done, setDone, doneCount, total } = useProgress(courseSlug, modules);
  const isDone = done.has(chapterSlug);

  return (
    <div className={`crs-complete${isDone ? " done" : ""}`}>
      <div role="status">
        <strong>{isDone ? "Lesson completed" : "Finished this lesson?"}</strong>
        <span>
          {doneCount === total
            ? "You have completed the whole course."
            : `${doneCount} of ${total} lessons complete. Progress is saved in this browser.`}
        </span>
      </div>
      <button type="button" className="crs-btn" aria-pressed={isDone} onClick={() => setDone(chapterSlug, !isDone)}>
        <Check done={isDone} />
        {isDone ? "Completed" : "Mark as complete"}
      </button>
    </div>
  );
}
