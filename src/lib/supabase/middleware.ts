import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { resolveCourseSegment } from "@/lib/course-path";
import { createAdminClient } from "@/lib/supabase/admin";

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const pathname = request.nextUrl.pathname;
  const legacyCourse = pathname.match(
    /^\/courses\/([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i
  );
  if (legacyCourse) {
    try {
      const admin = createAdminClient();
      const { data } = await admin.from("courses").select("id, title, created_at");
      const resolved = resolveCourseSegment(data ?? [], legacyCourse[1]);
      if (resolved?.legacy) {
        const url = request.nextUrl.clone();
        url.pathname = `/courses/${resolved.slug}`;
        return NextResponse.redirect(url, 308);
      }
    } catch {
      // The course page still points its canonical URL at the readable slug.
    }
  }

  const isAdminRoute = pathname.startsWith("/admin");
  const isProtectedStudentRoute =
    pathname.startsWith("/dashboard") ||
    pathname.startsWith("/browse") ||
    (pathname === "/course" || pathname.startsWith("/course/")) ||
    pathname.startsWith("/checkout") ||
    pathname.startsWith("/settings") ||
    pathname.startsWith("/tutor");

  if (!user && (isAdminRoute || isProtectedStudentRoute)) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("next", `${pathname}${request.nextUrl.search}`);
    return NextResponse.redirect(url);
  }

  if (user) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("role, disabled")
      .eq("id", user.id)
      .maybeSingle();

    if (profile?.disabled) {
      await supabase.auth.signOut();
      const url = request.nextUrl.clone();
      url.pathname = "/login";
      url.searchParams.set("error", "disabled");
      return NextResponse.redirect(url);
    }

    const role = profile?.role ?? "student";

    if (pathname === "/login" || pathname === "/signup") {
      const url = request.nextUrl.clone();
      url.pathname = role === "admin" ? "/admin" : "/dashboard";
      return NextResponse.redirect(url);
    }

    if (isAdminRoute && role !== "admin") {
      const url = request.nextUrl.clone();
      url.pathname = "/dashboard";
      return NextResponse.redirect(url);
    }

    if (pathname.startsWith("/dashboard") && role === "admin") {
      const url = request.nextUrl.clone();
      url.pathname = "/admin";
      return NextResponse.redirect(url);
    }
  }

  return supabaseResponse;
}
