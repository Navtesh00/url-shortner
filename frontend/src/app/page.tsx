import Link from "next/link";
import { BarChart3, Link2, Zap } from "lucide-react";
import { ShortenForm } from "@/components/shorten-form";

const features = [
  { icon: Zap, title: "302 redirects", body: "Cached in Redis, served in milliseconds." },
  { icon: BarChart3, title: "Visit analytics", body: "See clicks and the last time it was opened." },
  { icon: Link2, title: "Collision-free codes", body: "Seven characters, never a duplicate." },
];

export default function HomePage() {
  return (
    <main className="mx-auto w-full max-w-4xl px-4 pb-20 pt-16 sm:px-6 sm:pt-24">
      <section className="mx-auto max-w-2xl text-center">
        <div className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1 text-xs font-medium text-muted-foreground">
          <span className="size-1.5 rounded-full bg-teal" />
          7-character codes · visit tracking
        </div>

        <h1 className="mt-6 text-balance text-4xl font-semibold tracking-tight sm:text-5xl">
          Short links that{" "}
          <span className="text-brand">show you who clicked</span>.
        </h1>
        <p className="mx-auto mt-4 max-w-xl text-pretty text-muted-foreground">
          Paste a long URL, get a short one back, and watch the visits climb.
        </p>

        <div className="mt-10">
          <ShortenForm />
        </div>

        <p className="mt-6 text-sm text-muted-foreground">
          Already have a code?{" "}
          <Link href="/stats" className="font-medium text-brand underline-offset-4 hover:underline">
            Look up its stats
          </Link>
          .
        </p>
      </section>

      <section className="mt-16 grid gap-3 sm:grid-cols-3" aria-label="How it works">
        {features.map(({ icon: Icon, title, body }) => (
          <div key={title} className="rounded-xl border border-border bg-card p-4 text-left">
            <Icon className="size-4 text-brand" aria-hidden="true" />
            <h2 className="mt-3 text-sm font-semibold">{title}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{body}</p>
          </div>
        ))}
      </section>
    </main>
  );
}
