"use client";

import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";

export function HiddenAmount({ value, label }: { value: string; label: string }) {
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;
  return (
    <span className="inline-flex max-w-full flex-wrap items-center gap-1">
      <span aria-live="polite" className="break-all tabular-nums">
        {visible ? value : <><span aria-hidden="true">••••••</span><span className="sr-only">Amount hidden</span></>}
      </span>
      <button
        type="button"
        aria-label={`${visible ? "Hide" : "Show"} ${label.toLowerCase()} amount`}
        aria-pressed={visible}
        onClick={() => setVisible((current) => !current)}
        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Icon className="h-4 w-4" aria-hidden="true" />
      </button>
    </span>
  );
}
