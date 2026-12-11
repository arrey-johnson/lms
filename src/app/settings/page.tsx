import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { requireStudent } from "@/lib/auth";
import { privateRobots } from "@/lib/seo";

export const metadata: Metadata = privateRobots;
import {
  PasswordSettingsForm,
  ProfileSettingsPanel,
} from "@/components/settings-forms";

export default async function SettingsPage() {
  const { profile } = await requireStudent();
  const isAdmin = profile.role === "admin";

  return (
    <AppShell
      brandHref={isAdmin ? "/admin" : "/dashboard"}
      userLabel={profile.full_name || profile.email || "Account"}
      avatarUrl={profile.avatar_url}
      nav={
        isAdmin
          ? [
              { href: "/admin", label: "Overview" },
              { href: "/admin/courses", label: "Courses" },
              { href: "/admin/students", label: "Students" },
              { href: "/admin/payments", label: "Payments" },
            ]
          : [
              { href: "/dashboard", label: "My courses", shortLabel: "Courses" },
              { href: "/tutor", label: "AI Tutor", shortLabel: "Tutor" },
              { href: "/browse", label: "Browse courses", shortLabel: "Browse" },
            ]
      }
    >
      <div className="mx-auto max-w-3xl space-y-6">
        <div>
          <h1 className="font-[family-name:var(--font-display)] text-3xl text-slate-900 dark:text-white">
            Profile & settings
          </h1>
          <p className="mt-1 text-slate-500">
            Personalize your Promptstack Classroom identity and keep your
            account secure.
          </p>
        </div>

        <ProfileSettingsPanel profile={profile} />
        <PasswordSettingsForm />
      </div>
    </AppShell>
  );
}
