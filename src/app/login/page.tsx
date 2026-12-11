import type { Metadata } from "next";
import { LoginForm } from "@/components/login-form";
import { BrandLogo } from "@/components/brand-logo";
import { SiteFooter } from "@/components/site-footer";
import { privateRobots } from "@/lib/seo";

export const metadata: Metadata = privateRobots;

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{
    next?: string;
    error?: string;
    email?: string;
    verified?: string;
  }>;
}) {
  const params = await searchParams;
  const initialError =
    params.error === "disabled"
      ? "Your account has been disabled. Contact your instructor."
      : undefined;

  return (
    <div className="flex min-h-screen flex-col bg-transparent">
      <div className="flex flex-1 items-center justify-center px-3 py-8 sm:px-4 sm:py-12">
        <div className="w-full max-w-md rounded-2xl border border-[color:var(--border)]/80 bg-surface-elevated/90 p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_16px_40px_rgba(15,23,42,0.06)] backdrop-blur sm:p-8 dark:border-slate-800 dark:bg-slate-900/90 dark:shadow-xl">
          <BrandLogo href="/" size="lg" />
          <h1 className="mt-6 text-2xl font-semibold text-slate-900 dark:text-white">
            Sign in
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Welcome back to Promptstack Classroom.
          </p>
          <div className="mt-6">
            <LoginForm
              next={params.next}
              initialError={initialError}
              initialEmail={params.email}
              verified={params.verified === "1"}
            />
          </div>
        </div>
      </div>
      <SiteFooter />
    </div>
  );
}
