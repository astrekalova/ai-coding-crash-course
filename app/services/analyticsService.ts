import { eq, sql } from "drizzle-orm";
import { db } from "~/db";
import { courses, enrollments } from "~/db/schema";

// ─── Analytics Service ───
// Calculates all-time performance metrics across an instructor's courses,
// whatever their status.
// Uses positional parameters (project convention).

export function getInstructorAnalytics(instructorId: number) {
  const result = db
    .select({ students: sql<number>`count(distinct ${enrollments.userId})` })
    .from(enrollments)
    .innerJoin(courses, eq(enrollments.courseId, courses.id))
    .where(eq(courses.instructorId, instructorId))
    .get();

  return { totals: { students: result?.students ?? 0 } };
}
