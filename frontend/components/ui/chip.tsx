import * as React from "react"

import { cn } from "@/lib/utils"

/**
 * A filter you tap on and off: a watch, a course type, a stage. One look
 * wherever it's used (Dec 2026): a pale tint of the brand colour while it's on.
 * For "pick one of these few views" use the .seg switch or the tabs instead.
 */
function Chip({
  on,
  className,
  ...props
}: React.ComponentProps<"button"> & {
  /** Whether this filter is on. */
  on: boolean
}) {
  return (
    <button
      type="button"
      data-slot="chip"
      aria-pressed={on}
      className={cn(
        "tap-chip inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-[13px] font-medium transition-colors outline-none",
        "focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50",
        on
          ? "border-brand/45 bg-brand-soft text-brand-strong"
          : "border-border-strong bg-background text-muted-foreground hover:bg-muted hover:text-foreground dark:bg-white/[0.04]",
        className
      )}
      {...props}
    />
  )
}

export { Chip }
