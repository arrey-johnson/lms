import type { Metadata } from "next";
import { getAppUrl } from "@/lib/app-url";

export const SITE_NAME = "Promptstack Classroom";

export const SITE_DESCRIPTION =
  "Online courses taught with guided practice. Product management, AI for work, and other career skills you can use on the job.";

export const privateRobots: Metadata = {
  robots: { index: false, follow: false },
};

export function siteOrigin() {
  return getAppUrl() || "https://promptstackclassroom.com";
}

export function metaDescription(text: string | null | undefined, fallback: string) {
  const clean = (text || "").replace(/\s+/g, " ").trim();
  if (!clean) return fallback;
  if (clean.length <= 160) return clean;
  const cut = clean.slice(0, 157);
  const space = cut.lastIndexOf(" ");
  return `${(space > 80 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

export function courseJsonLd(input: {
  name: string;
  description: string;
  slug: string;
  price: number;
  lessons: { level: string | null; name: string }[];
}) {
  const origin = siteOrigin();
  const url = `${origin}/courses/${input.slug}`;
  const sections: { name: string; description: string }[] = [];
  for (const lesson of input.lessons) {
    const name = lesson.level || "Lessons";
    const current = sections[sections.length - 1];
    if (current && current.name === name) current.description = `${current.description}, ${lesson.name}`;
    else sections.push({ name, description: lesson.name });
  }

  return {
    "@context": "https://schema.org",
    "@type": "Course",
    name: input.name,
    description: input.description,
    url,
    inLanguage: "en",
    provider: {
      "@type": "Organization",
      name: SITE_NAME,
      url: origin,
      sameAs: "https://promptstacktechnologies.com",
    },
    offers: {
      "@type": "Offer",
      category: "Paid",
      price: input.price,
      priceCurrency: "XAF",
      availability: "https://schema.org/InStock",
      url,
    },
    hasCourseInstance: {
      "@type": "CourseInstance",
      courseMode: "Online",
    },
    teaches: input.lessons.map((lesson) => lesson.name),
    syllabusSections: sections.map((section) => ({
      "@type": "Syllabus",
      name: section.name,
      description: section.description,
    })),
  };
}

export function breadcrumbJsonLd(items: { name: string; path: string }[]) {
  const origin = siteOrigin();
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: `${origin}${item.path}`,
    })),
  };
}

export function courseListJsonLd(courses: { title: string; slug: string }[]) {
  const origin = siteOrigin();
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: `${SITE_NAME} courses`,
    itemListElement: courses.map((course, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: course.title,
      url: `${origin}/courses/${course.slug}`,
    })),
  };
}

export function websiteJsonLd() {
  const origin = siteOrigin();
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SITE_NAME,
    url: origin,
    description: SITE_DESCRIPTION,
    publisher: {
      "@type": "Organization",
      name: SITE_NAME,
      url: origin,
      sameAs: "https://promptstacktechnologies.com",
    },
  };
}
