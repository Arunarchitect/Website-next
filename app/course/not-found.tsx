import Link from "next/link";
import "./course.css";

export default function CourseNotFound() {
  return (
    <div className="crs-page">
      <div className="crs-message">
        <h1>Lesson or course not found</h1>
        <p>The address may have changed. You can find every course and lesson from the course list.</p>
        <Link href="/course" className="crs-btn">
          All courses
        </Link>
      </div>
    </div>
  );
}
