import Link from "next/link";
import { Link2Off } from "lucide-react";

export default function NotFound() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col items-center px-4 py-24 text-center">
      <span className="inline-flex size-12 items-center justify-center rounded-xl border border-border bg-card">
        <Link2Off className="size-5 text-brand" aria-hidden="true" />
      </span>
      <p className="mt-6 font-mono text-xs uppercase tracking-[0.2em] text-muted-foreground">404</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight">That link does not exist</h1>
      <p className="mt-3 max-w-md text-pretty text-muted-foreground">
        The short code may be wrong or the link may have been removed. Check the code, or shorten a
        new URL.
      </p>
      <div className="mt-8 flex items-center gap-3">
        <Link
          href="/"
          className="rounded-lg bg-brand px-4 py-2.5 text-sm font-medium text-brand-foreground transition-opacity hover:opacity-90"
        >
          Shorten a URL
        </Link>
        <Link
          href="/stats"
          className="rounded-lg border border-border bg-card px-4 py-2.5 text-sm font-medium transition-colors hover:bg-accent"
        >
          Look up stats
        </Link>
      </div>
    </main>
  );
}
