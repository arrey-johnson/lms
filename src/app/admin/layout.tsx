import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth";
import { AppShell } from "@/components/app-shell";
import { privateRobots } from "@/lib/seo";

export const metadata: Metadata = privateRobots;

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { profile } = await requireAdmin();

  return (
    <AppShell
      brandHref="/admin"
      userLabel={profile.full_name || profile.email || "Admin"}
      avatarUrl={profile.avatar_url}
      nav={[
        { href: "/admin", label: "Overview" },
        { href: "/admin/courses", label: "Courses" },
        { href: "/admin/students", label: "Students" },
        { href: "/admin/payments", label: "Payments" },
      ]}
    >
      {children}
    </AppShell>
  );
}
