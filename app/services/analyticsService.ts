import { eq, sql } from "drizzle-orm";
import { db } from "~/db";
import { courses, enrollments, purchases } from "~/db/schema";
import { getCoursesByInstructor } from "~/services/courseService";

// ─── Analytics Service ───
// Calculates all-time performance metrics across an instructor's courses,
// whatever their status.
// Uses positional parameters (project convention).

export function getInstructorAnalytics(instructorId: number) {
  const studentsByCourse = getStudentsByCourse(instructorId);
  const revenueByCourse = getRevenueByCourse(instructorId);

  return {
    totals: {
      students: getTotalStudents(instructorId),
      revenueCents: sum(revenueByCourse.values()),
    },
    // Same source as "My Courses", so both pages list courses in the same order.
    courses: getCoursesByInstructor(instructorId).map((course) => ({
      id: course.id,
      title: course.title,
      status: course.status,
      students: studentsByCourse.get(course.id) ?? 0,
      revenueCents: revenueByCourse.get(course.id) ?? 0,
    })),
  };
}

// Not the sum of the per-course counts: someone in two courses counts once here.
function getTotalStudents(instructorId: number) {
  const result = db
    .select({ students: sql<number>`count(distinct ${enrollments.userId})` })
    .from(enrollments)
    .innerJoin(courses, eq(enrollments.courseId, courses.id))
    .where(eq(courses.instructorId, instructorId))
    .get();

  return result?.students ?? 0;
}

function getStudentsByCourse(instructorId: number) {
  const rows = db
    .select({
      courseId: enrollments.courseId,
      students: sql<number>`count(distinct ${enrollments.userId})`,
    })
    .from(enrollments)
    .innerJoin(courses, eq(enrollments.courseId, courses.id))
    .where(eq(courses.instructorId, instructorId))
    .groupBy(enrollments.courseId)
    .all();

  return new Map(rows.map((row) => [row.courseId, row.students]));
}

// Every purchase counts at the amount paid, whether or not the buyer enrolled:
// a team purchase is one row covering all its seats.
function getRevenueByCourse(instructorId: number) {
  const rows = db
    .select({
      courseId: purchases.courseId,
      revenueCents: sql<number>`sum(${purchases.amountPaid})`,
    })
    .from(purchases)
    .innerJoin(courses, eq(purchases.courseId, courses.id))
    .where(eq(courses.instructorId, instructorId))
    .groupBy(purchases.courseId)
    .all();

  return new Map(rows.map((row) => [row.courseId, row.revenueCents]));
}

function sum(values: Iterable<number>) {
  let total = 0;
  for (const value of values) total += value;
  return total;
}
