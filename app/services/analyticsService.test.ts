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
import { redeemCoupon } from "./couponService";
import { createTeamPurchase } from "./purchaseService";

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
});
