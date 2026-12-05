"use client";

import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { AlertCircle, ArrowUpRight, BarChart3, CheckCircle2, Link2 } from "lucide-react";

import { buildShortLink, shortenUrl, type UrlRecord } from "@/lib/api";
import { isValidHttpUrl } from "@/lib/validators";
import { truncateMiddle } from "@/lib/format";
import { CopyField } from "@/components/copy-field";
import { CountUp } from "@/components/count-up";

export function ShortenForm() {
  const [longURL, setLongURL] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);
  const [record, setRecord] = useState<UrlRecord | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const value = longURL.trim();
    if (!isValidHttpUrl(value)) {
      setError("Enter a valid URL starting with http:// or https://");
      return;
    }

    setError(null);
    setIsPending(true);

    try {
      const created = await shortenUrl(value);
      setRecord(created);
      setLongURL("");
      toast.success("Short link ready");
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Could not shorten that URL";
      setError(message);
      toast.error(message);
    } finally {
      setIsPending(false);
    }
  }

  return (
    <div className="space-y-4 text-left">
      <form
        className="rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5"
        onSubmit={handleSubmit}
      >
        <label htmlFor="long-url" className="text-xs font-medium text-muted-foreground">
          Long URL
        </label>

        <div className="mt-2 flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Link2
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              id="long-url"
              value={longURL}
              onChange={(e) => {
                setLongURL(e.target.value);
                if (error) setError(null);
              }}
              disabled={isPending}
              type="url"
              inputMode="url"
              autoComplete="url"
              required
              placeholder="https://your-very-long-link.com/analytics?report=42"
              className="h-12 w-full rounded-lg border border-input bg-background pl-10 pr-4 text-sm placeholder:text-muted-foreground/70 focus:border-brand focus:outline-none focus:ring-2 focus:ring-ring/30 disabled:opacity-50"
            />
          </div>

          <button
            type="submit"
            disabled={isPending}
            className="inline-flex h-12 items-center justify-center whitespace-nowrap rounded-lg bg-brand px-6 text-sm font-medium text-brand-foreground transition-opacity hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isPending ? "Shortening…" : "Shorten"}
          </button>
        </div>

        {error ? (
          <p className="mt-3 flex items-start gap-1.5 text-sm text-destructive" role="alert">
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            {error}
          </p>
        ) : null}
      </form>

      {record ? <ShortenResult record={record} /> : null}
    </div>
  );
}

function ShortenResult({ record }: { record: UrlRecord }) {
  const shortLink = buildShortLink(record.shortURL);

  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
      <div className="mb-4 flex items-center gap-2">
        <CheckCircle2 className="size-4 text-teal" aria-hidden="true" />
        <h3 className="text-sm font-medium">Your short link</h3>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <CopyField value={shortLink} />
        <a
          href={shortLink}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          Open <ArrowUpRight className="size-3.5" aria-hidden="true" />
        </a>
      </div>

      <p className="mt-3 truncate text-xs text-muted-foreground" title={record.longURL}>
        {truncateMiddle(record.longURL, 64)}
      </p>

      <div className="mt-4 flex items-center gap-2 border-t border-border pt-4">
        <span className="text-xs text-muted-foreground">Clicks</span>
        <CountUp value={record.totalVisits} className="text-sm font-semibold tabular-nums" />
        <Link
          href={`/stats/${record.shortURL}`}
          className="ml-auto inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium text-teal transition-colors hover:bg-secondary"
        >
          <BarChart3 className="size-3.5" aria-hidden="true" />
          View stats
        </Link>
      </div>
    </div>
  );
}
