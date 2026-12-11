import { resolveCourseSegment } from "@/lib/course-path";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Course } from "@/lib/types";

function imageType(path: string) {
  const ext = path.split(".").pop()?.toLowerCase();
  if (ext === "png") return "image/png";
  if (ext === "webp") return "image/webp";
  if (ext === "gif") return "image/gif";
  return "image/jpeg";
}

export async function GET(_request: Request, context: { params: Promise<{ courseId: string }> }) {
  const { courseId } = await context.params;
  const admin = createAdminClient();
  const { data } = await admin.from("courses").select("id, title, created_at, thumbnail_path");
  const courses = (data ?? []) as Pick<Course, "id" | "title" | "created_at" | "thumbnail_path">[];
  const resolved = resolveCourseSegment(courses, courseId);
  const course = resolved ? courses.find((item) => item.id === resolved.id) : null;
  if (!course?.thumbnail_path) return new Response("Not found", { status: 404 });

  const file = await admin.storage.from("course-videos").download(course.thumbnail_path);
  if (file.error || !file.data) return new Response("Not found", { status: 404 });

  return new Response(file.data, {
    headers: {
      "Content-Type": imageType(course.thumbnail_path),
      "Cache-Control": "public, max-age=3600, s-maxage=86400",
    },
  });
}
