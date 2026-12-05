"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Code2, Link2 } from "lucide-react";

const links = [
  { href: "/", label: "Shorten" },
  { href: "/stats", label: "Stats" },
];

export function SiteHeader() {
  const pathname = usePathname();

  const isActive = (href: string) =>
    href === "/"
      ? pathname === "/" || pathname === "/shorten"
      : pathname.startsWith(href);

  return (
    <header className="sticky top-0 z-30 border-b border-border/80 bg-background/85 backdrop-blur">
      <div className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between gap-4 px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="inline-flex size-8 items-center justify-center rounded-md bg-brand text-brand-foreground">
            <Link2 className="size-4" aria-hidden="true" />
          </span>
          <span className="text-lg font-semibold tracking-tight">sho.rt</span>
        </Link>

        <nav aria-label="Primary" className="flex items-center gap-1 rounded-lg border border-border bg-card p-1">
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              aria-current={isActive(link.href) ? "page" : undefined}
              className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                isActive(link.href)
                  ? "bg-brand text-brand-foreground"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground"
              }`}
            >
              {link.label}
            </Link>
          ))}
        </nav>

        <a
          href="https://github.com/Navtesh00/url-shortner"
          target="_blank"
          rel="noreferrer"
          className="hidden items-center gap-1.5 rounded-md px-2.5 py-2 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground sm:inline-flex"
        >
          <Code2 className="size-4" aria-hidden="true" />
          Source
        </a>
      </div>
    </header>
  );
}
