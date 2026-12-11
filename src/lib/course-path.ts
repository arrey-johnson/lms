export type CoursePathSource = {
  id: string;
  title: string;
  created_at?: string | null;
};

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function courseSlug(title: string) {
  const slug = title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['’]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return slug || "course";
}

/** Stable public slugs. Older courses keep the shorter slug when two titles match. */
export function publicCourseSlugs(courses: CoursePathSource[]) {
  const ordered = [...courses].sort((a, b) => {
    const created = (a.created_at || "").localeCompare(b.created_at || "");
    return created || a.id.localeCompare(b.id);
  });
  const taken = new Set<string>();
  const byId = new Map<string, string>();
  for (const course of ordered) {
    const base = courseSlug(course.title);
    let slug = base;
    let suffix = 2;
    while (taken.has(slug)) {
      slug = `${base}-${suffix}`;
      suffix += 1;
    }
    taken.add(slug);
    byId.set(course.id, slug);
  }
  return byId;
}

export function resolveCourseSegment(courses: CoursePathSource[], segment: string) {
  const slugs = publicCourseSlugs(courses);
  if (UUID_RE.test(segment)) {
    const course = courses.find((item) => item.id === segment);
    if (!course) return null;
    return { id: course.id, slug: slugs.get(course.id) || courseSlug(course.title), legacy: true };
  }
  const course = courses.find((item) => slugs.get(item.id) === segment);
  if (!course) return null;
  return { id: course.id, slug: segment, legacy: false };
}
