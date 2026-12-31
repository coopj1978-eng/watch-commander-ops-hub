import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CrewSheet } from "@/components/home/CrewSheet";
import { firstKept } from "@/lib/keptSheet";
import { sheetShift } from "@/lib/rollCall";
import { useNow } from "@/lib/useNow";

const Logo = () => <img src="/logo.svg" alt="" width={56} height={56} className="h-14 w-14 rounded-2xl" />;

/** While the hub finds out who's signed in: the logo, and nothing that jumps when the page arrives. */
export function Starting() {
  return (
    <div role="status" className="grid min-h-dvh place-items-center bg-page">
      <Logo />
      <span className="sr-only">Opening The Station Hub</span>
    </div>
  );
}

/**
 * The hub didn't answer when it was opened: no signal, or it's restarting. Not
 * the sign-in page, which told people in a dead spot they'd been signed out.
 * Has another go by itself when the signal comes back. A WC or CC can still read
 * out the last roll call sheet this phone had.
 */
export function CantReach({ signedIn, onRetry }: { signedIn: boolean; onRetry: () => Promise<void> }) {
  const [trying, setTrying] = useState(false);
  const retry = async () => {
    setTrying(true);
    await onRetry();
    setTrying(false);
  };
  useEffect(() => {
    const back = () => void onRetry();
    window.addEventListener("online", back);
    return () => window.removeEventListener("online", back);
  }, [onRetry]);

  const now = useNow();
  const kept = signedIn ? firstKept(now) : null;
  const shift = kept && sheetShift(kept.shift_date, kept.shift_type);

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-8 bg-page px-4 py-[max(1.5rem,env(safe-area-inset-top))]">
      <div className="flex max-w-xs flex-col items-center text-center">
        <Logo />
        <h1 className="mt-5 text-lg font-semibold">Can't reach The Station Hub</h1>
        <p className="mt-1.5 text-pretty text-sm text-muted-foreground">
          {signedIn && "You're still signed in. "}Check your signal, then try again.
        </p>
        <Button className="mt-5" onClick={retry} disabled={trying}>
          {trying && <Loader2 className="animate-spin" />}{trying ? "Trying…" : "Try again"}
        </Button>
      </div>
      {shift && <div className="w-full max-w-md"><CrewSheet shift={shift} now={now} sheet={kept} old readOnly heading="h2" /></div>}
    </main>
  );
}
