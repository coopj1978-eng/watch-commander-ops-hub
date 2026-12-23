import { useQuery } from "@tanstack/react-query";
import { DidntLoad } from "@/components/DidntLoad";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import backend from "@/lib/backend";
import { didntLoad } from "@/lib/loads";

export const WATCHES = ["Red", "White", "Green", "Blue", "Amber"] as const;

/** Everyone on a watch, for picking one of them. */
export function useWatchRoster(watch: string) {
  return useQuery({
    queryKey: ["crewing-roster", watch],
    queryFn: () => backend.crewing.roster({ watch }),
    enabled: !!watch,
  });
}

/** Pick a watch, then someone on it. One pair for every form that asks "who?". */
export function WatchPerson({ label, watch, onWatch, person, onPerson, exclude, without }: {
  /** What the pair is for, read out before "watch" and "person". */
  label: string;
  watch: string;
  onWatch: (watch: string) => void;
  person: string;
  onPerson: (id: string) => void;
  /** Someone who can't be picked (the person it's for). */
  exclude?: string;
  /** A watch that can't be picked (their own, when it's another watch covering). */
  without?: string;
}) {
  const roster = useWatchRoster(watch);
  const members = (roster.data?.members ?? []).filter((m) => m.id !== exclude);
  const failed = didntLoad(roster);
  return (
    <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-2">
      <Select value={watch} onValueChange={(w) => { onWatch(w); onPerson(""); }}>
        <SelectTrigger aria-label={`${label}: watch`} className="w-full"><SelectValue placeholder="Watch" /></SelectTrigger>
        <SelectContent>{WATCHES.filter((w) => w !== without).map((w) => <SelectItem key={w} value={w}>{w}</SelectItem>)}</SelectContent>
      </Select>
      <Select value={person} onValueChange={onPerson} disabled={!roster.data}>
        <SelectTrigger aria-label={`${label}: person`} className="w-full"><SelectValue placeholder={!watch ? "Pick a watch first" : roster.data || failed ? "Pick a person" : "Loading…"} /></SelectTrigger>
        <SelectContent>
          {members.length === 0 && <SelectItem value="_none" disabled>Nobody on this watch</SelectItem>}
          {members.map((m) => <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>)}
        </SelectContent>
      </Select>
      {failed && <DidntLoad what={`${watch} Watch`} of={roster} className="col-span-2 text-[13px]" />}
    </div>
  );
}
