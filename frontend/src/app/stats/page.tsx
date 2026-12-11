"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Search } from "lucide-react";
import { isValidCode } from "@/lib/validators";

export default function StatsLookup() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = code.trim();
    if (!isValidCode(value)) {
      setError("A short code is 6 or 7 letters or numbers.");
      return;
    }
    setError(null);
    setCode("");
    router.push(`/stats/${value}`);
  }

  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-16 sm:py-24">
      <div className="text-center">
        <span className="inline-flex size-12 items-center justify-center rounded-xl border border-border bg-card">
          <Search className="size-5 text-brand" aria-hidden="true" />
        </span>
        <h1 className="mt-6 text-3xl font-semibold tracking-tight">View statistics</h1>
        <p className="mx-auto mt-2 max-w-md text-pretty text-muted-foreground">
          Enter a six- or seven-character code to see how many times that link has been clicked.
        </p>
      </div>

      <form
        className="mx-auto mt-8 flex max-w-md flex-col gap-2 sm:flex-row"
        onSubmit={handleSubmit}
      >
        <input
          value={code}
          onChange={(e) => {
            setCode(e.target.value);
            if (error) setError(null);
          }}
          minLength={6}
          maxLength={7}
          pattern="[A-Za-z0-9]{6,7}"
          placeholder="e.g. aB3xK9z"
          aria-label="Short code"
          aria-invalid={error ? true : undefined}
          className="h-12 flex-1 rounded-lg border border-input bg-card px-4 font-mono text-sm tracking-[0.2em] placeholder:tracking-normal placeholder:text-muted-foreground/70 focus:border-brand focus:outline-none focus:ring-2 focus:ring-ring/30"
        />
        <button
          type="submit"
          className="inline-flex h-12 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-brand px-5 text-sm font-medium text-brand-foreground transition-opacity hover:opacity-90"
        >
          Look up <ArrowRight className="size-4" aria-hidden="true" />
        </button>
      </form>

      {error ? (
        <p className="mx-auto mt-3 max-w-md text-center text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}

      <p className="mt-8 text-center text-xs text-muted-foreground">
        No code yet?{" "}
        <Link href="/" className="font-medium text-brand underline-offset-4 hover:underline">
          Shorten a URL
        </Link>{" "}
        and the result card links straight to its stats.
      </p>
    </main>
  );
}
