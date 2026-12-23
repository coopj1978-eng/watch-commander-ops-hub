import * as React from "react"

import { Label } from "@/components/ui/label"
import { cn } from "@/lib/utils"

interface FieldContextValue {
  /** The control's id, when the field holds just one. */
  id?: string
  labelId: string
  noteId?: string
  invalid?: boolean
}

const FieldContext = React.createContext<FieldContextValue | null>(null)

/** The Field a control sits in, or null. */
export const useField = () => React.useContext(FieldContext)

/**
 * Ties a control to the Field it sits in: its label, the note under it, and
 * whether it's wrong. Spread it before the control's own props, which win.
 */
export function useFieldProps() {
  const field = useField()
  if (!field) return {}
  return {
    id: field.id,
    "aria-describedby": field.noteId,
    "aria-invalid": field.invalid || undefined,
  }
}

/**
 * One labelled thing on a form: its label above, a hint or what's wrong below
 * (Dec 2026: pop-ups had half a dozen ways of doing this). Fields that can be
 * left empty say "optional"; the rest carry no star.
 *
 * The box inside finds its own label, so there are no ids to keep in step.
 * Use `group` when it holds a switch or more than one box, and give each box
 * its own aria-label.
 */
export function Field({ label, group = false, optional = false, hint, error, className, children }: {
  label: React.ReactNode
  group?: boolean
  optional?: boolean
  hint?: React.ReactNode
  error?: React.ReactNode
  className?: string
  children: React.ReactNode
}) {
  const uid = React.useId()
  const value: FieldContextValue = {
    id: group ? undefined : `${uid}c`,
    labelId: `${uid}l`,
    noteId: error || hint ? `${uid}n` : undefined,
    invalid: !!error,
  }
  const words = (
    <>
      {label}
      {optional && <span className="-ml-1 font-normal text-muted-foreground">(optional)</span>}
    </>
  )
  return (
    <div data-slot="field" className={cn("flex min-w-0 flex-col gap-2", className)}>
      {group
        ? <span id={value.labelId} className="flex items-center gap-2 text-sm leading-none font-medium">{words}</span>
        : <Label id={value.labelId} htmlFor={value.id}>{words}</Label>}
      <FieldContext.Provider value={value}>{children}</FieldContext.Provider>
      {error
        ? <p id={value.noteId} role="alert" className="text-[13px] leading-snug text-destructive">{error}</p>
        : hint
          ? <p id={value.noteId} className="text-[13px] leading-snug text-muted-foreground">{hint}</p>
          : null}
    </div>
  )
}
