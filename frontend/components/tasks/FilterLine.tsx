import { X } from "lucide-react";
import { Chip } from "@/components/ui/chip";

/** A filter that's on: what it's called, and what takes it off. */
export interface FilterOn { key: string; label: string; off: () => void }

/**
 * Over the board whenever something is hiding cards: how many are showing, and
 * what's on, each one a button that takes it off. Filters stay on from one
 * visit to the next (John, Dec 2026), so a new shift's checks must never be
 * missing from the board without a word.
 */
export default function FilterLine({ shown, of, on, onClear }: { shown: number; of: number; on: FilterOn[]; onClear: () => void }) {
  return (
    <div role="group" aria-label="Filters that are on" className="flex flex-wrap items-center gap-2">
      <p aria-live="polite" className="mr-1 text-sm text-(--cal-ink-2) max-md:basis-full">
        {of === 0 ? "No cards on the board" : <>Showing <span className="font-semibold tabular-nums text-(--cal-ink)">{shown}</span> of <span className="tabular-nums">{of}</span> {of === 1 ? "card" : "cards"}</>}
      </p>
      {on.map((f) => (
        <Chip key={f.key} on onClick={f.off} title="Take this filter off" className="min-w-0 max-w-full">
          <span className="truncate">{f.label}</span>
          <X aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
        </Chip>
      ))}
      {on.length > 1 && (
        <button type="button" onClick={onClear} className="cal-focus tap ml-1 cursor-pointer rounded-sm text-[13px] font-semibold text-(--cal-brand-text) underline-offset-4 hover:underline">
          Clear all
        </button>
      )}
    </div>
  );
}
