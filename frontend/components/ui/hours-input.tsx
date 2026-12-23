import * as React from "react"
import { Minus, Plus } from "lucide-react"

import { useFieldProps } from "@/components/ui/field"
import { cn } from "@/lib/utils"

const STEP = 0.5
const toHalf = (n: number) => Math.round(n / STEP) * STEP
const toPenny = (n: number) => Math.round(n * 100) / 100

/**
 * Hours, to the half: type them, or use the buttons. What's being typed is
 * left alone until you leave the box, so the 1 on the way to 12 isn't changed
 * under your fingers; then it's brought between `min` and `max`. The form is
 * told as you type, so it must not save hours outside the two.
 *
 * `exact` keeps what's typed, for hours that aren't in halves (a TOIL balance
 * of 38.3); the buttons still move by the half hour.
 */
export function HoursInput({ value, onChange, min, max, exact = false, className, ...props }: {
  value: number
  onChange: (hours: number) => void
  min: number
  max: number
  exact?: boolean
} & Omit<React.ComponentProps<"input">, "value" | "onChange" | "min" | "max" | "type">) {
  const field = useFieldProps()
  const tidy = exact ? toPenny : toHalf
  const [typed, setTyped] = React.useState<string | null>(null)
  const last = React.useRef(value)
  if (value >= min && value <= max) last.current = value

  const within = (n: number) => Math.min(max, Math.max(min, n))
  const settle = () => {
    if (typed === null) return
    const n = Number(typed)
    setTyped(null)
    onChange(typed.trim() && Number.isFinite(n) ? within(tidy(n)) : last.current)
  }
  // The next half hour up or down, even from hours booked to the minute.
  const move = (by: 1 | -1) => {
    setTyped(null)
    onChange(within(by > 0 ? Math.floor(value / STEP) * STEP + STEP : Math.ceil(value / STEP) * STEP - STEP))
  }

  const button = "grid w-10 shrink-0 place-items-center text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:pointer-events-none disabled:opacity-40 pointer-coarse:w-12"
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <div className="flex h-10 items-stretch overflow-hidden rounded-md border border-input bg-background shadow-xs focus-within:border-ring dark:bg-white/[0.04] pointer-coarse:h-11">
        <button type="button" aria-label="Half an hour less" disabled={value <= min} onClick={() => move(-1)} className={cn(button, "border-r border-border")}>
          <Minus className="size-4" />
        </button>
        <input
          {...field}
          type="text"
          inputMode="decimal"
          role="spinbutton"
          aria-valuenow={value}
          aria-valuemin={min}
          aria-valuemax={max}
          autoComplete="off"
          value={typed ?? String(Math.round(value * 100) / 100)}
          onChange={(e) => {
            const text = e.target.value.replace(",", ".")
            if (!/^\d{0,2}(\.\d{0,2})?$/.test(text)) return
            setTyped(text)
            onChange(tidy(Number(text) || 0))
          }}
          onBlur={settle}
          onKeyDown={(e) => {
            if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); move(e.key === "ArrowUp" ? 1 : -1) }
          }}
          className="w-16 min-w-0 bg-transparent text-center text-base font-semibold tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          {...props}
        />
        <button type="button" aria-label="Half an hour more" disabled={value >= max} onClick={() => move(1)} className={cn(button, "border-l border-border")}>
          <Plus className="size-4" />
        </button>
      </div>
      <span className="text-sm text-muted-foreground">{value === 1 ? "hour" : "hours"}</span>
    </div>
  )
}
