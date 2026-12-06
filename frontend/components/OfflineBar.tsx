import { useEffect, useState } from "react";
import { WifiOff } from "lucide-react";

// Phones lose signal in appliance bays and basements. Without this a request
// just fails and the page looks broken. React Query keeps showing what it last
// loaded and waits for the network, so the bar says how old that is and that
// changes will not save until the phone is back online (web-design W-12, Dec 2026).

const fmt = (d: Date) => d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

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

  // The live region is always there, so a screen reader hears the message when it appears.
  return (
    <div role="status" className="print:hidden">
      {offlineSince && (
        <div className="flex items-center gap-2 border-b border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-900 md:px-6 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
          <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Offline since {fmt(offlineSince)}. Showing what was loaded before then; changes will not save until
            you are back online.
          </span>
        </div>
      )}
    </div>
  );
}
