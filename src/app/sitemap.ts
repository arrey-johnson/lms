import type { MetadataRoute } from "next";
import { publicCourseSlugs } from "@/lib/course-path";
import { siteOrigin } from "@/lib/seo";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Course } from "@/lib/types";

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const origin = siteOrigin();
  const admin = createAdminClient();
  const { data } = await admin.from("courses").select("id, title, created_at");
  const courses = (data ?? []) as Pick<Course, "id" | "title" | "created_at">[];
  const slugs = publicCourseSlugs(courses);

  return [
    {
      url: origin,
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: `${origin}/courses`,
      changeFrequency: "daily",
      priority: 0.9,
    },
    ...courses.flatMap((course) => {
      const slug = slugs.get(course.id);
      if (!slug) return [];
      return [
        {
          url: `${origin}/courses/${slug}`,
          lastModified: course.created_at ? new Date(course.created_at) : undefined,
          changeFrequency: "weekly" as const,
          priority: 0.8,
        },
      ];
    }),
  ];
}
