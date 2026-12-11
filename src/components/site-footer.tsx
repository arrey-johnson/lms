import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="border-t border-[color:var(--border)]/50 bg-surface-elevated/50 py-5 dark:border-slate-800 dark:bg-slate-950/80">
      <div className="mx-auto flex max-w-6xl flex-col items-center justify-center gap-2 px-4 sm:flex-row sm:gap-6">
        <Link href="/courses" className="text-xs font-medium text-slate-500 transition hover:text-blue-700 dark:text-slate-400 dark:hover:text-blue-300">
          Courses
        </Link>
        <a
          href="https://promptstacktechnologies.com"
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs font-medium tracking-wide text-slate-500 transition hover:text-blue-700 dark:text-slate-400 dark:hover:text-blue-300"
        >
          Powered by{" "}
          <span className="text-blue-700 dark:text-blue-400">
            Promptstack Technologies
          </span>
        </a>
      </div>
    </footer>
  );
}
