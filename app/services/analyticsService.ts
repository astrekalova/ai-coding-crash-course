import { and, eq, sql } from "drizzle-orm";
import { db } from "~/db";
import {
  courses,
  enrollments,
  lessonProgress,
  lessons,
  LessonProgressStatus,
  modules,
  purchases,
  quizAttempts,
  quizzes,
} from "~/db/schema";
import { getCoursesByInstructor } from "~/services/courseService";

// ─── Analytics Service ───
// Calculates all-time performance metrics across an instructor's courses,
// whatever their status.
// Uses positional parameters (project convention).

export function getInstructorAnalytics(instructorId: number) {
  const studentsByCourse = getStudentsByCourse(instructorId);
  const revenueByCourse = getRevenueByCourse(instructorId);
  const completionByCourse = getCompletionByCourse(instructorId);
  const quizScoresByCourse = getQuizScoresByCourse(instructorId);

  return {
    totals: {
      students: getTotalStudents(instructorId),
      revenueCents: sum(revenueByCourse.values()),
      completionRate: mean(pool(completionByCourse)),
      averageQuizScore: mean(pool(quizScoresByCourse)),
    },
    // Same source as "My Courses", so both pages list courses in the same order.
    courses: getCoursesByInstructor(instructorId).map((course) => ({
      id: course.id,
      title: course.title,
      status: course.status,
      students: studentsByCourse.get(course.id) ?? 0,
      revenueCents: revenueByCourse.get(course.id) ?? 0,
      completionRate: mean(completionByCourse.get(course.id)),
      averageQuizScore: mean(quizScoresByCourse.get(course.id)),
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

// Compares lesson counts rather than progressService's percentage, whose rounding
// can show 100% for a student who is one lesson short. Courses without lessons
// or students have no entry, so they stay out of the overall rate.
function getCompletionByCourse(instructorId: number) {
  const studentProgress = db
    .select({
      courseId: enrollments.courseId,
      lessonCount: sql<number>`count(distinct ${lessons.id})`.as(
        "lesson_count"
      ),
      completedCount:
        sql<number>`count(distinct ${lessonProgress.lessonId})`.as(
          "completed_count"
        ),
    })
    .from(enrollments)
    .innerJoin(courses, eq(enrollments.courseId, courses.id))
    .innerJoin(modules, eq(modules.courseId, courses.id))
    .innerJoin(lessons, eq(lessons.moduleId, modules.id))
    .leftJoin(
      lessonProgress,
      and(
        eq(lessonProgress.lessonId, lessons.id),
        eq(lessonProgress.userId, enrollments.userId),
        eq(lessonProgress.status, LessonProgressStatus.Completed)
      )
    )
    .where(eq(courses.instructorId, instructorId))
    .groupBy(enrollments.courseId, enrollments.userId)
    .as("student_progress");

  const rows = db
    .select({
      courseId: studentProgress.courseId,
      sum: sql<number>`sum(${studentProgress.completedCount} = ${studentProgress.lessonCount})`,
      count: sql<number>`count(*)`,
    })
    .from(studentProgress)
    .groupBy(studentProgress.courseId)
    .all();

  return new Map(rows.map((row) => [row.courseId, row]));
}

// One score per enrolled student and quiz they attempted: their best. Taking the
// maximum also keeps duplicate enrollments from changing the result.
function getQuizScoresByCourse(instructorId: number) {
  const bestAttempts = db
    .select({
      courseId: modules.courseId,
      score: sql<number>`max(${quizAttempts.score})`.as("best_score"),
    })
    .from(quizAttempts)
    .innerJoin(quizzes, eq(quizAttempts.quizId, quizzes.id))
    .innerJoin(lessons, eq(quizzes.lessonId, lessons.id))
    .innerJoin(modules, eq(lessons.moduleId, modules.id))
    .innerJoin(courses, eq(modules.courseId, courses.id))
    .innerJoin(
      enrollments,
      and(
        eq(enrollments.courseId, courses.id),
        eq(enrollments.userId, quizAttempts.userId)
      )
    )
    .where(eq(courses.instructorId, instructorId))
    .groupBy(modules.courseId, quizAttempts.quizId, quizAttempts.userId)
    .as("best_attempts");

  const rows = db
    .select({
      courseId: bestAttempts.courseId,
      sum: sql<number>`sum(${bestAttempts.score})`,
      count: sql<number>`count(*)`,
    })
    .from(bestAttempts)
    .groupBy(bestAttempts.courseId)
    .all();

  return new Map(rows.map((row) => [row.courseId, row]));
}

type Tally = { sum: number; count: number };

/** The tally's mean, or null when there is nothing to measure. */
function mean(tally: Tally | undefined) {
  return tally && tally.count > 0 ? tally.sum / tally.count : null;
}

// Pooling weights every result equally, so a large course outweighs a small one.
function pool(tallies: Map<number, Tally>): Tally {
  return {
    sum: sum(Array.from(tallies.values(), (tally) => tally.sum)),
    count: sum(Array.from(tallies.values(), (tally) => tally.count)),
  };
}

function sum(values: Iterable<number>) {
  let total = 0;
  for (const value of values) total += value;
  return total;
}
