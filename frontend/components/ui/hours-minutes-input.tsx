import * as React from "react"
import { Minus, Plus } from "lucide-react"

import { useField } from "@/components/ui/field"
import { typedHours, typedMinutes, typeInto, type Typed } from "@/lib/hoursTyping"
import { cn } from "@/lib/utils"
import { fromMinutes, toMinutes } from "~backend/lib/hoursMinutes"

const HALF = 30

/**
 * Hours and minutes, to the minute, each in its own box (Dec 2026: TOIL was
 * typed as a decimal, so 38 hours 30 went in as 38.3 and counted as 38 hours
 * 18). A dot or a colon after the hours moves on to the minutes, so 9.30 is
 * typed as it's said. The buttons go by the half hour; `buttons={false}` leaves
 * them out where there's no room.
 *
 * What's being typed is left alone until you leave the boxes: then 90 minutes
 * becomes 1 hour 30, and it's brought between `min` and `max`. The form is told
 * as you type, so it must not save hours outside the two. Hours go in and come
 * out as they're kept, as decimals.
 */
export function HoursMinutesInput({ value, onChange, min, max, buttons = true, className }: {
  value: number
  onChange: (hours: number) => void
  min: number
  max: number
  buttons?: boolean
  className?: string
}) {
  const field = useField()
  const minutesBox = React.useRef<HTMLInputElement>(null)
  // The first thing typed after going into a box, or tapping it again, replaces
  // what's in it. It's selected for that, but an iPhone can put the cursor where
  // it was tapped.
  const fresh = React.useRef(false)
  const [kept, setKept] = React.useState<Typed | null>(null)
  // Shown for as long as it's what the form has: pressing Day or Night there
  // changes the hours, and what was typed before mustn't hide that.
  const typed = kept && typedHours(kept) === value ? kept : null
  // What was there before the typing, not what it went through on the way.
  const last = React.useRef(value)
  if (!typed && value >= min && value <= max) last.current = value

  const total = Math.max(0, toMinutes(value))
  const shown = typed ?? { h: String(Math.floor(total / 60)), m: String(total % 60).padStart(2, "0") }
  const digits = String(Math.floor(max)).length

  const set = (minutes: number) => {
    setKept(null)
    onChange(fromMinutes(Math.min(toMinutes(max), Math.max(toMinutes(min), minutes))))
  }
  // Emptied, or 0: back to what was there.
  const settle = () => { if (typed) set(typedMinutes(typed) || toMinutes(last.current)) }
  // To the next whole step up or down, even from hours that aren't on one.
  const move = (by: 1 | -1, step: number) => set(by > 0 ? Math.floor(total / step) * step + step : Math.ceil(total / step) * step - step)

  const change = (box: keyof Typed) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = typeInto(box, e.target.value, shown, { fresh: fresh.current, digits })
    if (!next) return
    fresh.current = false
    setKept(next.typed)
    onChange(typedHours(next.typed))
    if (next.onward) minutesBox.current?.focus()
  }

  const number = (box: keyof Typed, name: string, unit: string, of: { now: number; min: number; max: number }) => (
    // The two meet in the middle, so they're read as one; anywhere in a half can be tapped.
    <label className={cn("flex flex-1 cursor-text items-center gap-0.5 has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-ring has-[input:focus-visible]:ring-inset", box === "h" ? "justify-end pl-2.5 pr-1.5" : "pl-1.5 pr-2.5")}>
      <input
        ref={box === "m" ? minutesBox : undefined}
        id={box === "h" ? field?.id : undefined}
        type="text"
        // The number pad with a dot on it, for whoever types 9.30.
        inputMode={box === "h" ? "decimal" : "numeric"}
        role="spinbutton"
        aria-label={name}
        aria-valuenow={of.now}
        aria-valuemin={of.min}
        aria-valuemax={of.max}
        aria-invalid={field?.invalid || undefined}
        autoComplete="off"
        value={shown[box]}
        // A 1 typed over a 1 isn't a change, and the 2 after it makes 12.
        onInput={(e) => { if (e.currentTarget.value === shown[box]) fresh.current = false }}
        onChange={change(box)}
        onFocus={(e) => { fresh.current = true; e.currentTarget.select() }}
        onClick={(e) => { fresh.current = true; e.currentTarget.select() }}
        onKeyDown={(e) => {
          if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return
          e.preventDefault()
          const by = e.key === "ArrowUp" ? 1 : -1
          if (box === "h") set(total + by * 60)
          else move(by, 5)
        }}
        // web-design-ok: the half it's in shows the focus, on the label above
        className={cn("min-w-0 bg-transparent text-right text-base font-semibold tabular-nums outline-none", digits > 2 && box === "h" ? "w-[3.5ch]" : "w-[2.5ch]")}
      />
      <span aria-hidden="true" className="text-sm text-muted-foreground">{unit}</span>
    </label>
  )

  const button = "grid w-10 shrink-0 place-items-center text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:pointer-events-none disabled:opacity-40 pointer-coarse:w-12"
  return (
    <div
      role="group"
      aria-labelledby={field?.labelId}
      aria-describedby={field?.noteId}
      // Going from one box to the other isn't leaving.
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) settle() }}
      className={cn("flex h-9 items-stretch overflow-hidden rounded-md border border-input bg-background shadow-xs focus-within:border-ring dark:bg-white/[0.04] pointer-coarse:h-11", className)}
    >
      {buttons && (
        <button type="button" aria-label="Half an hour less" disabled={value <= min} onClick={() => move(-1, HALF)} className={cn(button, "border-r border-border")}>
          <Minus className="size-4" />
        </button>
      )}
      {number("h", "Hours", "h", { now: Math.floor(total / 60), min: Math.floor(min), max: Math.floor(max) })}
      {number("m", "Minutes", "m", { now: total % 60, min: 0, max: 59 })}
      {buttons && (
        <button type="button" aria-label="Half an hour more" disabled={value >= max} onClick={() => move(1, HALF)} className={cn(button, "border-l border-border")}>
          <Plus className="size-4" />
        </button>
      )}
    </div>
  )
}
