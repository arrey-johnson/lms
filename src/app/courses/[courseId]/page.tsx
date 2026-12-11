import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import type { Metadata } from "next";
import { PlayCircle } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { CurrencySwitcher } from "@/components/currency-switcher";
import { JsonLd } from "@/components/json-ld";
import { PriceLabel } from "@/components/price-label";
import { SiteFooter } from "@/components/site-footer";
import { courseStudyLabel } from "@/content/ai-foundations-module-1";
import { getCurrentProfile } from "@/lib/auth";
import { resolveCourseSegment } from "@/lib/course-path";
import { breadcrumbJsonLd, courseJsonLd, metaDescription, SITE_NAME } from "@/lib/seo";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Course, Module } from "@/lib/types";

function coursePrice(course: { price_cents?: number | null }) {
  return typeof course.price_cents === "number" && course.price_cents > 0 ? course.price_cents : 9900;
}

function lessonParts(title: string) {
  const splitAt = title.indexOf(": ");
  if (splitAt === -1) return { level: null as string | null, name: title };
  return { level: title.slice(0, splitAt), name: title.slice(splitAt + 2) };
}

function PurchaseCard({
  priceCents,
  studyLabel,
  href,
  label,
  note,
}: {
  priceCents: number;
  studyLabel: string;
  href: string;
  label: string;
  note: string;
}) {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900 p-4">
      <p className="text-2xl font-bold text-white">
        <PriceLabel priceCents={priceCents} />
      </p>
      <p className="mt-1 text-xs text-slate-400">{studyLabel}</p>
      <Link
        href={href}
        className="mt-4 inline-flex h-10 w-full items-center justify-center rounded-md bg-[#0070F8] text-sm font-semibold text-white transition hover:bg-blue-700"
      >
        {label}
      </Link>
      <p className="mt-3 text-xs leading-5 text-slate-500">{note}</p>
    </div>
  );
}

async function loadPublicCourse(segment: string) {
  const admin = createAdminClient();
  const { data } = await admin.from("courses").select("*");
  const courses = (data ?? []) as Course[];
  const resolved = resolveCourseSegment(courses, segment);
  const course = resolved ? courses.find((item) => item.id === resolved.id) ?? null : null;
  return { admin, course, resolved };
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ courseId: string }>;
}): Promise<Metadata> {
  const { courseId } = await params;
  const { course, resolved } = await loadPublicCourse(courseId);
  if (!course || !resolved) return { title: "Course" };
  const description = metaDescription(
    course.description,
    `${course.title} is an online course from ${SITE_NAME}. Read the lesson path before you buy.`
  );
  const canonical = `/courses/${resolved.slug}`;
  const image = course.thumbnail_path ? `${canonical}/cover` : undefined;
  return {
    title: course.title,
    description,
    alternates: { canonical },
    openGraph: {
      type: "website",
      url: canonical,
      title: course.title,
      description,
      images: image ? [{ url: image, alt: `${course.title} course cover` }] : undefined,
    },
    twitter: {
      card: image ? "summary_large_image" : "summary",
      title: course.title,
      description,
      images: image ? [image] : undefined,
    },
  };
}

export default async function CourseDetailPage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}) {
  const { courseId: segment } = await params;
  const { admin, course, resolved } = await loadPublicCourse(segment);
  if (!course || !resolved) notFound();
  if (resolved.legacy) permanentRedirect(`/courses/${resolved.slug}`);

  const courseId = course.id;
  const { profile, userId } = await getCurrentProfile();
  const typed = course;
  const { data: moduleRows } = await admin
    .from("modules")
    .select("id, title, description, order_index")
    .eq("course_id", courseId)
    .order("order_index", { ascending: true });

  const lessons = ((moduleRows ?? []) as Pick<Module, "id" | "title" | "description" | "order_index">[]).map(
    (lesson, index) => ({
      ...lesson,
      number: index + 1,
      ...lessonParts(lesson.title),
    })
  );

  const groups: { level: string | null; lessons: typeof lessons }[] = [];
  for (const lesson of lessons) {
    const current = groups[groups.length - 1];
    if (current && current.level === lesson.level) current.lessons.push(lesson);
    else groups.push({ level: lesson.level, lessons: [lesson] });
  }

  let owned = profile?.role === "admin";
  if (!owned && userId) {
    const { data: enrollment } = await admin
      .from("enrollments")
      .select("id")
      .eq("user_id", userId)
      .eq("course_id", courseId)
      .maybeSingle();
    owned = Boolean(enrollment);
  }

  const publicPath = `/courses/${resolved.slug}`;
  const thumbnailUrl = typed.thumbnail_path ? `${publicPath}/cover` : null;

  const priceCents = coursePrice(typed);
  const checkoutPath = `/checkout/${courseId}`;
  const buyHref = profile ? checkoutPath : `/signup?next=${encodeURIComponent(checkoutPath)}`;
  const studyLabel = courseStudyLabel(typed.curriculum_slug, lessons.length);
  const description =
    typed.description ||
    `${typed.title} is an online course from ${SITE_NAME}. Read the lesson path before you buy.`;
  const actionHref = owned ? `/course/${courseId}` : buyHref;
  const actionLabel = owned ? "Open classroom" : "Buy";
  const actionNote = owned
    ? "You already have this course. Open it when you want to study."
    : "Look through the lessons, then buy when you want to study them.";

  return (
    <div className="flex min-h-screen flex-col bg-transparent">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-3 py-3 sm:px-4 sm:py-4 md:px-6">
        <BrandLogo href="/" size="lg" className="max-w-[10.5rem] sm:max-w-[12rem] md:max-w-none" />
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-3">
          <CurrencySwitcher />
          {profile ? (
            <Link
              href={profile.role === "admin" ? "/admin" : "/dashboard"}
              className="inline-flex h-9 items-center rounded-lg bg-[#0070F8] px-3 text-xs font-medium text-white transition hover:bg-blue-700 sm:h-10 sm:px-4 sm:text-sm"
            >
              {profile.role === "admin" ? "Admin" : "My courses"}
            </Link>
          ) : (
            <>
              <Link
                href="/login"
                className="hidden h-10 items-center rounded-lg px-3 text-sm font-medium text-slate-200 transition hover:bg-slate-800 sm:inline-flex sm:px-4"
              >
                Sign in
              </Link>
              <Link
                href="/signup"
                className="inline-flex h-9 items-center rounded-lg bg-[#0070F8] px-3 text-xs font-medium text-white transition hover:bg-blue-700 sm:h-10 sm:px-4 sm:text-sm"
              >
                Get started
              </Link>
            </>
          )}
        </div>
      </header>

      <JsonLd
        data={[
          courseJsonLd({
            name: typed.title,
            description,
            slug: resolved.slug,
            price: priceCents,
            lessons: lessons.map((lesson) => ({ level: lesson.level, name: lesson.name })),
          }),
          breadcrumbJsonLd([
            { name: "Home", path: "/" },
            { name: "Courses", path: "/courses" },
            { name: typed.title, path: publicPath },
          ]),
        ]}
      />
      <main className="mx-auto w-full max-w-6xl flex-1 px-3 py-6 sm:px-4 sm:py-8 md:px-6">
        <nav aria-label="Breadcrumb" className="text-sm text-slate-400">
          <ol className="flex flex-wrap items-center gap-1.5">
            <li>
              <Link href="/" className="transition hover:text-white">
                Home
              </Link>
            </li>
            <li aria-hidden="true">/</li>
            <li>
              <Link href="/courses" className="transition hover:text-white">
                Courses
              </Link>
            </li>
            <li aria-hidden="true">/</li>
            <li className="text-white">{typed.title}</li>
          </ol>
        </nav>

        <div className="mt-4 lg:grid lg:grid-cols-[minmax(0,1fr)_18rem] lg:items-start lg:gap-6">
          <div className="min-w-0">
            <article className="overflow-hidden rounded-lg border border-slate-800 bg-slate-900">
              <div className="relative aspect-[16/9] bg-slate-800">
                {thumbnailUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={thumbnailUrl} alt={`${typed.title} course cover`} className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-slate-400">
                    <PlayCircle className="h-10 w-10" />
                  </div>
                )}
              </div>
              <div className="space-y-3 p-4 sm:p-6">
                <h1 className="font-[family-name:var(--font-display)] text-3xl text-white">{typed.title}</h1>
                {typed.description ? (
                  <p className="text-sm leading-6 text-slate-300">{typed.description}</p>
                ) : null}
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{studyLabel}</p>
              </div>
            </article>

            <div className="mt-4 lg:hidden">
              <PurchaseCard
                priceCents={priceCents}
                studyLabel={studyLabel}
                href={actionHref}
                label={actionLabel}
                note={actionNote}
              />
            </div>

            <section className="mt-8">
              <h2 className="text-lg font-semibold text-white">Lessons</h2>
              <p className="mt-1 text-sm text-slate-400">
                This is the path you study after you buy. Each lesson is taught in the classroom.
              </p>
              {groups.length > 0 ? (
                <div className="mt-4 space-y-6">
                  {groups.map((group) => (
                    <div key={group.level ?? "lessons"}>
                      {group.level ? (
                        <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{group.level}</h3>
                      ) : null}
                      <ol
                        className={`${group.level ? "mt-2" : ""} divide-y divide-slate-800 overflow-hidden rounded-lg border border-slate-800 bg-slate-900`}
                      >
                        {group.lessons.map((lesson) => (
                          <li key={lesson.id} className="flex gap-3 px-4 py-3">
                            <span className="w-6 shrink-0 pt-0.5 text-xs font-semibold tabular-nums text-slate-500">
                              {lesson.number}
                            </span>
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-white">{lesson.name}</p>
                              {lesson.description ? (
                                <p className="mt-0.5 text-xs leading-5 text-slate-400">{lesson.description}</p>
                              ) : null}
                            </div>
                          </li>
                        ))}
                      </ol>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="mt-4 rounded-lg border border-dashed border-slate-700 px-4 py-8 text-center text-sm text-slate-400">
                  Lessons for this course are still being added.
                </p>
              )}
            </section>
          </div>

          <aside className="mt-6 hidden lg:sticky lg:top-4 lg:mt-0 lg:block">
            <PurchaseCard
              priceCents={priceCents}
              studyLabel={studyLabel}
              href={actionHref}
              label={actionLabel}
              note={actionNote}
            />
          </aside>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
