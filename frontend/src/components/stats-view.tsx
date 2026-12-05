"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowUpRight, CalendarClock, Eye } from "lucide-react";
import { buildShortLink, displayOrigin } from "@/lib/api";
import { formatAbsolute, formatRelative } from "@/lib/format";
import { CopyField } from "@/components/copy-field";
import { CountUp } from "@/components/count-up";

export function StatsView({ record }: {
  record: {
    _id: string;
    longURL: string;
    shortURL: string;
    totalVisits: number;
    lastVisitedAt: string | null;
    createdAt: string;
    updatedAt: string;
  }
}) {
  const shortLink = buildShortLink(record.shortURL);

  // Render a deterministic absolute timestamp first so SSR and client match,
  // then swap to a live relative string after hydration.
  const [label, setLabel] = useState<string>(
    record.lastVisitedAt ? formatAbsolute(record.lastVisitedAt) : "Never"
  );

  useEffect(() => {
    const lastVisitedAt = record.lastVisitedAt;

    if (!lastVisitedAt) {
      const id = setTimeout(() => setLabel("Never"), 0);
      return () => clearTimeout(id);
    }

    const tick = () => setLabel(formatRelative(lastVisitedAt));

    // Defer the first update so we never call setState synchronously in the
    // effect body (keeps React 19's cascading-render lint happy).
    const id = setTimeout(tick, 0);
    const timer = setInterval(tick, 60_000);
    return () => {
      clearTimeout(id);
      clearInterval(timer);
    };
  }, [record.lastVisitedAt]);

  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-12 sm:py-16">
      <Link
        href="/stats"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-3.5" aria-hidden="true" />
        All stats
      </Link>

      <header className="mt-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-muted-foreground">
            Short code
          </p>
          <h1 className="mt-1 font-mono text-3xl font-semibold tracking-tight">{record.shortURL}</h1>
        </div>
        <a
          href={shortLink}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          Open link <ArrowUpRight className="size-3.5" aria-hidden="true" />
        </a>
      </header>

      <section aria-label="Link performance" className="mt-6 grid gap-3 sm:grid-cols-2">
        <div className="rounded-2xl border border-border bg-card p-5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <Eye className="size-3.5" aria-hidden="true" /> Total clicks
          </div>
          <CountUp
            value={record.totalVisits}
            className="mt-2 block text-4xl font-semibold tabular-nums tracking-tight"
          />
        </div>
        <div className="rounded-2xl border border-border bg-card p-5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <CalendarClock className="size-3.5" aria-hidden="true" /> Last visit
          </div>
          <p className="mt-2 text-lg font-medium">{label}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Created {formatAbsolute(record.createdAt)}
          </p>
        </div>
      </section>

      <section className="mt-3 space-y-4 rounded-2xl border border-border bg-card p-5">
        <div>
          <p className="text-xs font-medium text-muted-foreground">Short link</p>
          <div className="mt-2">
            <CopyField value={shortLink} />
          </div>
        </div>

        <div className="border-t border-border pt-4">
          <p className="text-xs font-medium text-muted-foreground">Destination</p>
          <a
            href={record.longURL}
            target="_blank"
            rel="noreferrer"
            className="mt-1 block break-all text-sm text-teal underline-offset-4 hover:underline"
            title={record.longURL}
          >
            {displayOrigin(record.longURL)}
          </a>
        </div>
      </section>
    </main>
  );
}
