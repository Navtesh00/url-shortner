import { Check, Copy } from "lucide-react";
import { useState } from "react";

export function CopyField({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);

  async function onCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard may be unavailable; nothing to do.
    }
  }

  return (
    <button
      type="button"
      onClick={onCopy}
      aria-label={copied ? "Copied" : `Copy ${value}`}
      className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-border bg-muted/60 px-3 py-2.5 font-mono text-sm text-foreground transition-colors hover:bg-accent"
    >
      <span className="truncate">{value}</span>
      <span className="ml-auto shrink-0 text-muted-foreground">
        {copied ? (
          <Check className="size-3.5 text-teal" aria-hidden="true" />
        ) : (
          <Copy className="size-3.5" aria-hidden="true" />
        )}
      </span>
    </button>
  );
}
