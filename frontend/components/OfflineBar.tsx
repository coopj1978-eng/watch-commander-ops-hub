import { useEffect, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CloudOff, WifiOff } from "lucide-react";
import { askAgain, useLoadTrouble } from "@/lib/loads";
import { cn } from "@/lib/utils";
import { PAGE_WIDTH } from "./PageContainer";

// Phones lose signal in appliance bays and basements. Without this a request
// just fails and the page looks broken, or worse, looks empty. The hub keeps
// showing what it last loaded, so the bar says how old that is, that changes
// won't save with no signal (web-design W-12, Dec 2026), and when part of a
// page never arrived and nothing on the page says so (lib/loads.ts).

const clock = (d: Date) => d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
/** "14:05", or "Tue 14:05" when that wasn't today. */
const when = (ms: number) => {
  const d = new Date(ms);
  return d.toDateString() === new Date().toDateString() ? clock(d) : `${d.toLocaleDateString("en-GB", { weekday: "short" })} ${clock(d)}`;
};

export function OfflineBar() {
  const [offlineSince, setOfflineSince] = useState<Date | null>(() =>
    typeof navigator !== "undefined" && navigator.onLine === false ? new Date() : null,
  );

  useEffect(() => {
    const goOffline = () => setOfflineSince((d) => d ?? new Date());
    const goOnline = () => setOfflineSince(null);
    window.addEventListener("offline", goOffline);
    window.addEventListener("online", goOnline);
    return () => {
      window.removeEventListener("offline", goOffline);
      window.removeEventListener("online", goOnline);
    };
  }, []);

  const client = useQueryClient();
  const { missing, oldSince, trying } = useLoadTrouble();
  const again = (
    <button type="button" onClick={() => askAgain(client)} className="tap font-semibold underline underline-offset-2">
      {trying ? "Trying…" : "Try again"}
    </button>
  );

  let says: ReactNode = null;
  if (offlineSince) {
    says = <>Offline since {clock(offlineSince)}. This is what had loaded before then, and changes won't save until you're back online.</>;
  } else if (missing) {
    says = <>Some of this page didn't load, so parts of it may be missing. {again}</>;
  } else if (oldSince !== null) {
    says = <>The hub isn't answering, so this may be out of date. It last updated at {when(oldSince)}. {again}</>;
  }
  const Icon = offlineSince ? WifiOff : CloudOff;

  // The live region is always there, so a screen reader hears the message when it
  // appears. It sits under the top bar, not in the page: empty, it still took
  // the page's spacing and left a gap above every title.
  return (
    <div role="status" className="print:hidden">
      {says && (
        <div className="border-b border-amber-300 bg-amber-50 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
          <div className={cn(PAGE_WIDTH, "flex items-start gap-2 py-2")}>
            <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p>{says}</p>
          </div>
        </div>
      )}
    </div>
  );
}
