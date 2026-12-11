import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { requireStudent } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Classroom } from "@/components/tutor/classroom";
import { ClassroomShell } from "@/components/tutor/classroom-shell";
import { privateRobots } from "@/lib/seo";
import type { Course } from "@/lib/types";

export const metadata: Metadata = privateRobots;

export default async function CoursePage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}) {
  const { profile, userId } = await requireStudent();
  const { courseId } = await params;
  const supabase = await createClient();
  const isAdmin = profile.role === "admin";

  if (!isAdmin) {
    const { data: enrollment } = await supabase
      .from("enrollments")
      .select("id")
      .eq("user_id", userId)
      .eq("course_id", courseId)
      .maybeSingle();

    if (!enrollment) redirect("/dashboard");
  }

  const { data: course } = await supabase.from("courses").select("id, title").eq("id", courseId).maybeSingle();
  if (!course) notFound();

  const { data: modules } = await supabase
    .from("modules")
    .select("id, title")
    .eq("course_id", courseId)
    .order("order_index", { ascending: true });

  const typed = course as Pick<Course, "id" | "title">;

  return (
    <ClassroomShell>
      <Classroom
        courseId={typed.id}
        courseTitle={typed.title}
        modules={(modules ?? []).map((module) => ({ id: module.id as string, title: module.title as string }))}
      />
    </ClassroomShell>
  );
}
