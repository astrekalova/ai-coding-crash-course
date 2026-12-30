import { describe, it, expect, beforeEach, vi } from "vitest";
import { createTestDb, seedBaseData } from "~/test/setup";
import * as schema from "~/db/schema";

let testDb: ReturnType<typeof createTestDb>;
let base: ReturnType<typeof seedBaseData>;

vi.mock("~/db", () => ({
  get db() {
    return testDb;
  },
}));

// Import after mock so the module picks up our test db
import { getInstructorAnalytics } from "./analyticsService";
import { recordAttempt } from "./quizService";
import { redeemCoupon } from "./couponService";
import { updateCoursePrice } from "./courseService";
import { markEnrollmentComplete } from "./enrollmentService";
import { markLessonComplete, markLessonInProgress } from "./progressService";
import { createPurchase, createTeamPurchase } from "./purchaseService";

let nextId = 0;

function createUser(role: schema.UserRole) {
  nextId += 1;
  return testDb
    .insert(schema.users)
    .values({
      name: `User ${nextId}`,
      email: `user${nextId}@example.com`,
      role,
    })
    .returning()
    .get();
}

function createCourse(
  instructorId: number,
  status = schema.CourseStatus.Published
) {
  nextId += 1;
  return testDb
    .insert(schema.courses)
    .values({
      title: `Course ${nextId}`,
      slug: `course-${nextId}`,
      description: "A course",
      salesCopy: "Sales copy",
      instructorId,
      categoryId: base.category.id,
      status,
    })
    .returning()
    .get();
}

// Inserted directly so tests can create the duplicates the database allows.
function enroll(userId: number, courseId: number) {
  testDb.insert(schema.enrollments).values({ userId, courseId }).run();
}

function addLessons(courseId: number, count: number) {
  const module = testDb
    .insert(schema.modules)
    .values({ courseId, title: "Module", position: 1 })
    .returning()
    .get();

  return Array.from({ length: count }, (_, i) =>
    testDb
      .insert(schema.lessons)
      .values({
        moduleId: module.id,
        title: `Lesson ${i + 1}`,
        position: i + 1,
      })
      .returning()
      .get()
  );
}

function completeLessons(userId: number, lessons: { id: number }[]) {
  for (const lesson of lessons) markLessonComplete(userId, lesson.id);
}

function addQuiz(courseId: number) {
  const [lesson] = addLessons(courseId, 1);
  return testDb
    .insert(schema.quizzes)
    .values({ lessonId: lesson.id, title: "Quiz", passingScore: 0.7 })
    .returning()
    .get();
}

function attemptQuiz(userId: number, quizId: number, score: number) {
  recordAttempt(userId, quizId, score, score >= 0.7);
}

describe("getInstructorAnalytics", () => {
  beforeEach(() => {
    testDb = createTestDb();
    base = seedBaseData(testDb);
  });

  describe("total students", () => {
    it("counts each student enrolled in the instructor's course", () => {
      enroll(base.user.id, base.course.id);
      enroll(createUser(schema.UserRole.Student).id, base.course.id);

      expect(getInstructorAnalytics(base.instructor.id).totals.students).toBe(
        2
      );
    });

    it("never includes another instructor's students", () => {
      const otherInstructor = createUser(schema.UserRole.Instructor);
      const otherCourse = createCourse(otherInstructor.id);
      enroll(base.user.id, base.course.id);
      enroll(createUser(schema.UserRole.Student).id, otherCourse.id);

      expect(getInstructorAnalytics(base.instructor.id).totals.students).toBe(
        1
      );
    });

    it("counts someone enrolled in two of the instructor's courses once", () => {
      const secondCourse = createCourse(base.instructor.id);
      enroll(base.user.id, base.course.id);
      enroll(base.user.id, secondCourse.id);

      expect(getInstructorAnalytics(base.instructor.id).totals.students).toBe(
        1
      );
    });

    it("counts duplicate enrollments in one course once", () => {
      enroll(base.user.id, base.course.id);
      enroll(base.user.id, base.course.id);

      expect(getInstructorAnalytics(base.instructor.id).totals.students).toBe(
        1
      );
    });

    it("covers draft, published and archived courses", () => {
      for (const status of [
        schema.CourseStatus.Draft,
        schema.CourseStatus.Published,
        schema.CourseStatus.Archived,
      ]) {
        const course = createCourse(base.instructor.id, status);
        enroll(createUser(schema.UserRole.Student).id, course.id);
      }

      expect(getInstructorAnalytics(base.instructor.id).totals.students).toBe(
        3
      );
    });

    it("counts coupon redeemers but not the team buyer or unredeemed seats", () => {
      const buyer = createUser(schema.UserRole.Student);
      const { coupons } = createTeamPurchase(
        buyer.id,
        base.course.id,
        30000,
        "US",
        3
      );
      redeemCoupon(coupons[0].code, base.user.id, "US");

      expect(getInstructorAnalytics(base.instructor.id).totals.students).toBe(
        1
      );
    });

    it("is 0 when the instructor's courses have no students", () => {
      expect(getInstructorAnalytics(base.instructor.id).totals.students).toBe(
        0
      );
    });

    it("is 0 when the instructor has no courses", () => {
      const newInstructor = createUser(schema.UserRole.Instructor);
      enroll(base.user.id, base.course.id);

      expect(getInstructorAnalytics(newInstructor.id).totals.students).toBe(0);
    });
  });

  describe("courses", () => {
    it("lists every course the instructor owns with its status, in My Courses order", () => {
      const draft = createCourse(base.instructor.id, schema.CourseStatus.Draft);
      const archived = createCourse(
        base.instructor.id,
        schema.CourseStatus.Archived
      );

      const { courses } = getInstructorAnalytics(base.instructor.id);

      expect(courses).toMatchObject([
        { id: base.course.id, title: "Test Course", status: "published" },
        { id: draft.id, title: draft.title, status: "draft" },
        { id: archived.id, title: archived.title, status: "archived" },
      ]);
    });

    it("counts a student in two courses once in each row and once in the total", () => {
      const secondCourse = createCourse(base.instructor.id);
      enroll(base.user.id, base.course.id);
      enroll(base.user.id, secondCourse.id);
      enroll(createUser(schema.UserRole.Student).id, secondCourse.id);

      expect(getInstructorAnalytics(base.instructor.id)).toMatchObject({
        totals: { students: 2 },
        courses: [
          { id: base.course.id, students: 1 },
          { id: secondCourse.id, students: 2 },
        ],
      });
    });

    it("counts duplicate enrollments once", () => {
      enroll(base.user.id, base.course.id);
      enroll(base.user.id, base.course.id);

      const { courses } = getInstructorAnalytics(base.instructor.id);

      expect(courses).toMatchObject([{ id: base.course.id, students: 1 }]);
    });

    it("shows 0 for a course with no students", () => {
      const { courses } = getInstructorAnalytics(base.instructor.id);

      expect(courses).toMatchObject([{ id: base.course.id, students: 0 }]);
    });

    it("never includes another instructor's courses", () => {
      const otherInstructor = createUser(schema.UserRole.Instructor);
      const otherCourse = createCourse(otherInstructor.id);
      enroll(base.user.id, otherCourse.id);

      const { courses } = getInstructorAnalytics(base.instructor.id);

      expect(courses).toMatchObject([{ id: base.course.id, students: 0 }]);
    });

    it("has zero counts and null rates in total when the instructor has no courses", () => {
      const newInstructor = createUser(schema.UserRole.Instructor);

      expect(getInstructorAnalytics(newInstructor.id)).toEqual({
        totals: {
          students: 0,
          revenueCents: 0,
          completionRate: null,
          averageQuizScore: null,
        },
        courses: [],
      });
    });
  });

  describe("gross revenue", () => {
    it("sums what buyers paid, per course and in total", () => {
      const secondCourse = createCourse(base.instructor.id);
      const secondBuyer = createUser(schema.UserRole.Student);
      createPurchase(base.user.id, base.course.id, 4999, "US");
      createPurchase(secondBuyer.id, base.course.id, 1500, "IN");
      createPurchase(base.user.id, secondCourse.id, 2000, "US");

      expect(getInstructorAnalytics(base.instructor.id)).toMatchObject({
        totals: { revenueCents: 8499 },
        courses: [
          { id: base.course.id, revenueCents: 6499 },
          { id: secondCourse.id, revenueCents: 2000 },
        ],
      });
    });

    it("is 0 for a course with no purchases", () => {
      enroll(base.user.id, base.course.id);

      expect(getInstructorAnalytics(base.instructor.id)).toMatchObject({
        totals: { revenueCents: 0 },
        courses: [{ id: base.course.id, revenueCents: 0 }],
      });
    });

    it("counts a team purchase once at its full amount when the buyer is not enrolled", () => {
      const buyer = createUser(schema.UserRole.Student);
      const { coupons } = createTeamPurchase(
        buyer.id,
        base.course.id,
        30000,
        "US",
        3
      );
      redeemCoupon(coupons[0].code, base.user.id, "US");
      createPurchase(
        createUser(schema.UserRole.Student).id,
        base.course.id,
        5000,
        "US"
      );

      expect(getInstructorAnalytics(base.instructor.id)).toMatchObject({
        totals: { revenueCents: 35000 },
        courses: [{ id: base.course.id, revenueCents: 35000 }],
      });
    });

    it("uses the amount paid, not the current course price", () => {
      createPurchase(base.user.id, base.course.id, 1999, "US");
      updateCoursePrice(base.course.id, 9900);

      expect(
        getInstructorAnalytics(base.instructor.id).totals.revenueCents
      ).toBe(1999);
    });

    it("includes draft and archived courses but never another instructor's sales", () => {
      const draft = createCourse(base.instructor.id, schema.CourseStatus.Draft);
      const archived = createCourse(
        base.instructor.id,
        schema.CourseStatus.Archived
      );
      const otherCourse = createCourse(
        createUser(schema.UserRole.Instructor).id
      );
      createPurchase(base.user.id, draft.id, 1000, "US");
      createPurchase(base.user.id, archived.id, 2000, "US");
      createPurchase(base.user.id, otherCourse.id, 7000, "US");

      expect(getInstructorAnalytics(base.instructor.id)).toMatchObject({
        totals: { revenueCents: 3000 },
        courses: [
          { id: base.course.id, revenueCents: 0 },
          { id: draft.id, revenueCents: 1000 },
          { id: archived.id, revenueCents: 2000 },
        ],
      });
    });
  });

  describe("completion rate", () => {
    it("is the share of enrolled students who completed every lesson", () => {
      const lessons = addLessons(base.course.id, 2);
      const finisher = createUser(schema.UserRole.Student);
      enroll(base.user.id, base.course.id);
      enroll(finisher.id, base.course.id);
      completeLessons(finisher.id, lessons);

      expect(getInstructorAnalytics(base.instructor.id)).toMatchObject({
        totals: { completionRate: 0.5 },
        courses: [{ id: base.course.id, completionRate: 0.5 }],
      });
    });

    it("is null for a course with no lessons or no students", () => {
      const noStudents = createCourse(base.instructor.id);
      addLessons(noStudents.id, 1);
      enroll(base.user.id, base.course.id);

      expect(getInstructorAnalytics(base.instructor.id)).toMatchObject({
        totals: { completionRate: null },
        courses: [
          { id: base.course.id, completionRate: null },
          { id: noStudents.id, completionRate: null },
        ],
      });
    });

    it("counts only completed lessons, not lessons in progress", () => {
      const [first, second] = addLessons(base.course.id, 2);
      enroll(base.user.id, base.course.id);
      markLessonComplete(base.user.id, first.id);
      markLessonInProgress(base.user.id, second.id);

      expect(
        getInstructorAnalytics(base.instructor.id).totals.completionRate
      ).toBe(0);
    });

    it("counts duplicate enrollments once", () => {
      const lessons = addLessons(base.course.id, 2);
      const finisher = createUser(schema.UserRole.Student);
      enroll(base.user.id, base.course.id);
      enroll(finisher.id, base.course.id);
      enroll(finisher.id, base.course.id);
      completeLessons(finisher.id, lessons);

      expect(getInstructorAnalytics(base.instructor.id)).toMatchObject({
        totals: { completionRate: 0.5 },
        courses: [{ id: base.course.id, completionRate: 0.5 }],
      });
    });

    it("counts a student one lesson short of a long course as incomplete", () => {
      const lessons = addLessons(base.course.id, 250);
      enroll(base.user.id, base.course.id);
      completeLessons(base.user.id, lessons.slice(1));

      expect(
        getInstructorAnalytics(base.instructor.id).totals.completionRate
      ).toBe(0);
    });

    it("makes an earlier finisher incomplete until they complete an added lesson", () => {
      enroll(base.user.id, base.course.id);
      completeLessons(base.user.id, addLessons(base.course.id, 2));
      expect(
        getInstructorAnalytics(base.instructor.id).totals.completionRate
      ).toBe(1);

      const added = addLessons(base.course.id, 1);
      expect(
        getInstructorAnalytics(base.instructor.id).totals.completionRate
      ).toBe(0);

      completeLessons(base.user.id, added);
      expect(
        getInstructorAnalytics(base.instructor.id).totals.completionRate
      ).toBe(1);
    });

    it("ignores the enrollment's completed-at field", () => {
      addLessons(base.course.id, 1);
      enroll(base.user.id, base.course.id);
      markEnrollmentComplete(base.user.id, base.course.id);

      expect(
        getInstructorAnalytics(base.instructor.id).totals.completionRate
      ).toBe(0);
    });

    it("pools enrollments across courses, leaving out courses with no lessons", () => {
      const smallCourse = createCourse(base.instructor.id);
      const emptyCourse = createCourse(base.instructor.id);
      addLessons(base.course.id, 1);
      const smallCourseLessons = addLessons(smallCourse.id, 1);
      for (let i = 0; i < 3; i++) {
        enroll(createUser(schema.UserRole.Student).id, base.course.id);
      }
      enroll(base.user.id, smallCourse.id);
      completeLessons(base.user.id, smallCourseLessons);
      enroll(base.user.id, emptyCourse.id);

      expect(getInstructorAnalytics(base.instructor.id)).toMatchObject({
        totals: { completionRate: 0.25 },
        courses: [
          { id: base.course.id, completionRate: 0 },
          { id: smallCourse.id, completionRate: 1 },
          { id: emptyCourse.id, completionRate: null },
        ],
      });
    });

    it("ignores people who are not enrolled and other instructors' courses", () => {
      const otherCourse = createCourse(
        createUser(schema.UserRole.Instructor).id
      );
      const lessons = addLessons(base.course.id, 1);
      const visitor = createUser(schema.UserRole.Student);
      enroll(base.user.id, base.course.id);
      completeLessons(visitor.id, lessons);
      enroll(visitor.id, otherCourse.id);
      completeLessons(visitor.id, addLessons(otherCourse.id, 1));

      expect(getInstructorAnalytics(base.instructor.id)).toMatchObject({
        totals: { completionRate: 0 },
        courses: [{ id: base.course.id, completionRate: 0 }],
      });
    });
  });

  describe("average quiz score", () => {
    it("averages scores per course, pooling every score in the total", () => {
      const smallCourse = createCourse(base.instructor.id);
      const quiz = addQuiz(base.course.id);
      const smallCourseQuiz = addQuiz(smallCourse.id);
      for (const score of [0.5, 0.5, 0.5]) {
        const student = createUser(schema.UserRole.Student);
        enroll(student.id, base.course.id);
        attemptQuiz(student.id, quiz.id, score);
      }
      enroll(base.user.id, smallCourse.id);
      attemptQuiz(base.user.id, smallCourseQuiz.id, 1);

      expect(getInstructorAnalytics(base.instructor.id)).toMatchObject({
        totals: { averageQuizScore: 0.625 },
        courses: [
          { id: base.course.id, averageQuizScore: 0.5 },
          { id: smallCourse.id, averageQuizScore: 1 },
        ],
      });
    });

    it("counts only the best attempt per student and quiz", () => {
      const firstQuiz = addQuiz(base.course.id);
      const secondQuiz = addQuiz(base.course.id);
      enroll(base.user.id, base.course.id);
      attemptQuiz(base.user.id, firstQuiz.id, 0.25);
      attemptQuiz(base.user.id, firstQuiz.id, 1);
      attemptQuiz(base.user.id, firstQuiz.id, 0.75);
      attemptQuiz(base.user.id, secondQuiz.id, 0.5);

      expect(getInstructorAnalytics(base.instructor.id)).toMatchObject({
        totals: { averageQuizScore: 0.75 },
        courses: [{ id: base.course.id, averageQuizScore: 0.75 }],
      });
    });

    it("ignores attempts by people who are not enrolled in the course", () => {
      const secondCourse = createCourse(base.instructor.id);
      const quiz = addQuiz(base.course.id);
      const elsewhere = createUser(schema.UserRole.Student);
      enroll(base.user.id, base.course.id);
      enroll(elsewhere.id, secondCourse.id);
      attemptQuiz(base.user.id, quiz.id, 0.5);
      attemptQuiz(elsewhere.id, quiz.id, 1);
      attemptQuiz(base.instructor.id, quiz.id, 1);

      expect(getInstructorAnalytics(base.instructor.id)).toMatchObject({
        totals: { averageQuizScore: 0.5 },
        courses: [
          { id: base.course.id, averageQuizScore: 0.5 },
          { id: secondCourse.id, averageQuizScore: null },
        ],
      });
    });

    it("leaves out students who have not attempted a quiz", () => {
      const quiz = addQuiz(base.course.id);
      addQuiz(base.course.id);
      enroll(base.user.id, base.course.id);
      enroll(createUser(schema.UserRole.Student).id, base.course.id);
      attemptQuiz(base.user.id, quiz.id, 0.75);

      expect(
        getInstructorAnalytics(base.instructor.id).totals.averageQuizScore
      ).toBe(0.75);
    });

    it("is null, not zero, when there are no eligible attempts", () => {
      addQuiz(base.course.id);
      enroll(base.user.id, base.course.id);

      expect(getInstructorAnalytics(base.instructor.id)).toMatchObject({
        totals: { averageQuizScore: null },
        courses: [{ id: base.course.id, averageQuizScore: null }],
      });
    });

    it("is zero when every best attempt scored zero", () => {
      const quiz = addQuiz(base.course.id);
      enroll(base.user.id, base.course.id);
      attemptQuiz(base.user.id, quiz.id, 0);

      expect(
        getInstructorAnalytics(base.instructor.id).totals.averageQuizScore
      ).toBe(0);
    });

    it("is not changed by duplicate enrollments", () => {
      const quiz = addQuiz(base.course.id);
      const classmate = createUser(schema.UserRole.Student);
      enroll(base.user.id, base.course.id);
      enroll(base.user.id, base.course.id);
      enroll(classmate.id, base.course.id);
      attemptQuiz(base.user.id, quiz.id, 1);
      attemptQuiz(classmate.id, quiz.id, 0.5);

      expect(
        getInstructorAnalytics(base.instructor.id).totals.averageQuizScore
      ).toBe(0.75);
    });

    it("never includes another instructor's quizzes", () => {
      const otherCourse = createCourse(
        createUser(schema.UserRole.Instructor).id
      );
      const otherQuiz = addQuiz(otherCourse.id);
      enroll(base.user.id, otherCourse.id);
      attemptQuiz(base.user.id, otherQuiz.id, 1);

      expect(
        getInstructorAnalytics(base.instructor.id).totals.averageQuizScore
      ).toBeNull();
    });
  });
});
