import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="border-t border-border/80">
      <div className="mx-auto flex w-full max-w-5xl flex-col items-center justify-between gap-2 px-4 py-6 text-xs text-muted-foreground sm:flex-row sm:px-6">
        <p>Next.js · Express · MongoDB · Redis — built by Navtesh Gophane</p>
        <p className="font-mono">
          <Link href="/stats" className="transition-colors hover:text-foreground">
            /stats
          </Link>
          <span className="mx-2 text-border">·</span>
          <a
            href="https://github.com/Navtesh00/url-shortner"
            target="_blank"
            rel="noreferrer"
            className="transition-colors hover:text-foreground"
          >
            GitHub
          </a>
        </p>
      </div>
    </footer>
  );
}
