import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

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
 * Has another go by itself when the signal comes back.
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

  return (
    <main className="grid min-h-dvh place-items-center bg-page p-6">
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
    </main>
  );
}
