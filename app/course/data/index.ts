import type { Course } from "../types";
import { bonsaiCourse } from "./bonsai";

/**
 * Courses that live in the frontend and need no backend.
 * Set USE_DEMO_COURSES to false to read every course from the Django API again.
 */
export const USE_DEMO_COURSES = true;

export const DEMO_COURSES: Course[] = USE_DEMO_COURSES ? [bonsaiCourse] : [];
