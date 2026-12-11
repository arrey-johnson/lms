"use client";

import Link from "next/link";
import { PriceLabel } from "@/components/price-label";

export function EnrollButton({
  courseId,
  priceCents,
  cta = "Buy",
  href,
  viewHref,
}: {
  courseId: string;
  courseTitle: string;
  priceCents: number;
  cta?: string;
  href?: string;
  viewHref?: string;
}) {
  const destination = href || `/checkout/${courseId}`;
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-bold text-slate-900 dark:text-white">
        <PriceLabel priceCents={priceCents} />
      </p>
      <div className={viewHref ? "grid grid-cols-2 gap-2" : undefined}>
        {viewHref ? (
          <Link
            href={viewHref}
            className="inline-flex h-8 items-center justify-center rounded-md border border-slate-300 bg-white px-2 text-[11px] font-semibold text-slate-800 transition hover:bg-slate-100 dark:border-slate-600 dark:bg-transparent dark:text-white dark:hover:bg-slate-800"
          >
            View course
          </Link>
        ) : null}
        <Link
          href={destination}
          className="inline-flex h-8 w-full items-center justify-center rounded-md bg-[#0070F8] px-3 text-xs font-semibold text-white transition hover:bg-blue-700"
        >
          {cta}
        </Link>
      </div>
    </div>
  );
}
