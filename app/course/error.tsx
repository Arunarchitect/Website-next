"use client";

import Link from "next/link";
import "./course.css";

export default function CourseError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="crs-page">
      <div className="crs-message">
        <h1>This page couldn&apos;t be loaded</h1>
        <p>The course server didn&apos;t answer. Check that it is running, then try again.</p>
        <button type="button" className="crs-btn" onClick={reset}>
          Try again
        </button>
        <Link href="/course" className="crs-btn">
          All courses
        </Link>
      </div>
    </div>
  );
}
