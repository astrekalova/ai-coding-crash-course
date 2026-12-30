import { Link, isRouteErrorResponse } from "react-router";
import type { Route } from "./+types/instructor.analytics";
import { requireInstructor } from "~/lib/access.server";
import { getInstructorAnalytics } from "~/services/analyticsService";
import { Button } from "~/components/ui/button";
import { Card, CardContent } from "~/components/ui/card";
import { CourseStatusBadge } from "~/components/course-status-badge";
import { Skeleton } from "~/components/ui/skeleton";
import {
  AlertTriangle,
  CircleCheck,
  ClipboardCheck,
  DollarSign,
  GraduationCap,
  Plus,
  Users,
} from "lucide-react";
import { formatCurrency, formatPercent } from "~/lib/utils";

export function meta() {
  return [
    { title: "Analytics — Cadence" },
    { name: "description", content: "See how your courses are performing" },
  ];
}

export async function loader({ request }: Route.LoaderArgs) {
  const { userId } = await requireInstructor(request);

  return getInstructorAnalytics(userId);
}

function TotalCard({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: React.ReactNode;
}) {
  return (
    <Card>
      <CardContent>
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          {icon}
          {label}
        </div>
        <p className="mt-2 text-3xl font-bold">{value}</p>
      </CardContent>
    </Card>
  );
}

export default function InstructorAnalytics({
  loaderData,
}: Route.ComponentProps) {
  const { totals, courses } = loaderData;

  return (
    <div className="mx-auto max-w-7xl p-6 lg:p-8">
      <nav className="mb-6 text-sm text-muted-foreground">
        <Link to="/" className="hover:text-foreground">
          Home
        </Link>
        <span className="mx-2">/</span>
        <span className="text-foreground">Analytics</span>
      </nav>

      <div className="mb-8">
        <h1 className="text-3xl font-bold">Analytics</h1>
        <p className="mt-1 text-muted-foreground">
          All-time performance across your courses
        </p>
      </div>

      {courses.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <GraduationCap className="mb-4 size-12 text-muted-foreground/50" />
          <h2 className="text-lg font-medium">No courses yet</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Create your first course to start seeing analytics.
          </p>
          <Link to="/instructor/new" className="mt-4">
            <Button>
              <Plus className="mr-2 size-4" />
              Create course
            </Button>
          </Link>
        </div>
      ) : (
        <>
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            <TotalCard
              icon={<Users className="size-4" />}
              label="Students"
              value={totals.students}
            />
            <TotalCard
              icon={<DollarSign className="size-4" />}
              label="Gross revenue"
              value={formatCurrency(totals.revenueCents)}
            />
            <TotalCard
              icon={<CircleCheck className="size-4" />}
              label="Completion rate"
              value={formatPercent(totals.completionRate)}
            />
            <TotalCard
              icon={<ClipboardCheck className="size-4" />}
              label="Average quiz score"
              value={formatPercent(totals.averageQuizScore)}
            />
          </div>

          <Card className="mt-6 overflow-hidden py-0">
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-border bg-muted/50 text-xs uppercase tracking-wider text-muted-foreground">
                      <th className="px-4 py-3 text-left font-medium">
                        Course
                      </th>
                      <th className="px-4 py-3 text-left font-medium">
                        Status
                      </th>
                      <th className="px-4 py-3 text-right font-medium">
                        Students
                      </th>
                      <th className="px-4 py-3 text-right font-medium">
                        Gross revenue
                      </th>
                      <th className="px-4 py-3 text-right font-medium">
                        Completion rate
                      </th>
                      <th className="px-4 py-3 text-right font-medium">
                        Average quiz score
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {courses.map((course) => (
                      <tr
                        key={course.id}
                        className="border-b border-border text-sm last:border-0"
                      >
                        <td className="px-4 py-3">
                          <Link
                            to={`/instructor/${course.id}`}
                            className="font-medium hover:text-primary"
                          >
                            {course.title}
                          </Link>
                        </td>
                        <td className="px-4 py-3">
                          <CourseStatusBadge status={course.status} />
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          {course.students}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          {formatCurrency(course.revenueCents)}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          {formatPercent(course.completionRate)}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          {formatPercent(course.averageQuizScore)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

export function HydrateFallback() {
  return (
    <div className="mx-auto max-w-7xl p-6 lg:p-8">
      <Skeleton className="mb-6 h-4 w-40" />
      <Skeleton className="mb-2 h-9 w-40" />
      <Skeleton className="mb-8 h-5 w-72" />
      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-32 w-full" />
        ))}
      </div>
      <Skeleton className="mt-6 h-48 w-full" />
    </div>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  let title = "Something went wrong";
  let message = "An unexpected error occurred while loading your analytics.";

  if (isRouteErrorResponse(error)) {
    if (error.status === 401) {
      title = "Sign in required";
      message =
        typeof error.data === "string"
          ? error.data
          : "Please select a user from the DevUI panel.";
    } else if (error.status === 403) {
      title = "Not allowed";
      message =
        typeof error.data === "string"
          ? error.data
          : "You don't have access to this page.";
    } else {
      title = `Error ${error.status}`;
      message = typeof error.data === "string" ? error.data : error.statusText;
    }
  }

  return (
    <div className="flex min-h-[50vh] items-center justify-center p-6">
      <div className="text-center">
        <AlertTriangle className="mx-auto mb-4 size-12 text-muted-foreground" />
        <h1 className="mb-2 text-2xl font-bold">{title}</h1>
        <p className="mb-6 text-muted-foreground">{message}</p>
        <Link to="/courses">
          <Button>Browse Courses</Button>
        </Link>
      </div>
    </div>
  );
}
