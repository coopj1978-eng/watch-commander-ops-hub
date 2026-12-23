import * as React from "react"

import { useField } from "@/components/ui/field"
import { cn } from "@/lib/utils"

const STEP: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }

interface SegmentedOption<T extends string> {
  value: T
  label: React.ReactNode
  /** What picking it means, when it means something: the tile takes that colour. */
  tone?: "success" | "warning" | "danger"
  /** Fills the tile: this answer changes what was there. */
  strong?: boolean
}

/**
 * Pick one of a few: a raised tile in a groove (.seg in index.css). It works
 * as radio buttons should: one Tab stop, and the arrow keys move along it.
 * Give it a `label`, or put it in a Field with `group`.
 *
 * For filters that go on and off use Chip; for the views of a page, PageTabs.
 */
export function Segmented<T extends string>({ value, onChange, options, label, disabled, className }: {
  value: T | null
  onChange: (value: T) => void
  options: readonly SegmentedOption<T>[]
  label?: string
  disabled?: boolean
  className?: string
}) {
  const field = useField()
  const picked = options.findIndex((o) => o.value === value)
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = STEP[e.key]
    if (!step || disabled) return
    e.preventDefault()
    const from = picked < 0 ? (step > 0 ? -1 : 0) : picked
    const to = (from + step + options.length) % options.length
    onChange(options[to].value)
    e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')[to]?.focus()
  }
  return (
    <div
      data-slot="segmented"
      role="radiogroup"
      aria-label={label}
      aria-labelledby={label ? undefined : field?.labelId}
      aria-describedby={field?.noteId}
      onKeyDown={onKeyDown}
      className={cn("seg h-10", className)}
    >
      {options.map((o, i) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          data-tone={o.tone}
          data-strong={o.strong || undefined}
          tabIndex={i === Math.max(picked, 0) ? 0 : -1}
          disabled={disabled}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** An option with its colour beside it: a priority, a calendar. */
export const DotLabel = ({ color, children }: { color: string; children: React.ReactNode }) => (
  <span className="inline-flex items-center gap-1.5">
    <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ background: color }} />
    {children}
  </span>
)

/** The two shifts of a day, for the switch every booking form needs. */
export const DAY_NIGHT = [{ value: "Day", label: "Day" }, { value: "Night", label: "Night" }] as const
