import type { MetadataRoute } from "next";
import { siteOrigin } from "@/lib/seo";

export default function robots(): MetadataRoute.Robots {
  const origin = siteOrigin();
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/admin",
        "/api/",
        "/browse",
        "/checkout",
        "/course/",
        "/dashboard",
        "/login",
        "/settings",
        "/signup",
        "/tutor",
        "/verify-email",
      ],
    },
    sitemap: `${origin}/sitemap.xml`,
    host: origin,
  };
}
