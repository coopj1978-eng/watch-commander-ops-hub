import { useEffect, useState, type ComponentProps, type ReactNode } from "react";
import { Eye, EyeOff, TriangleAlert } from "lucide-react";
import { getWatchShiftStatus } from "@/lib/shiftRota";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";

// The pages you can see without signing in: sign in, a forgotten password, a
// reset or invite link, a new account. One frame for all of them, so the link
// a Watch Commander sends opens on something that's plainly the same hub.

const WATCHES = ["Red", "White", "Green", "Blue", "Amber"];

/** The dark "control room" side: a live clock and which watch is on duty now (from the rota, so it needs no sign-in). */
function StationSide({ clockOnPhone }: { clockOnPhone: boolean }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(id);
  }, []);
  const onDuty = WATCHES.map((w) => ({ w, s: getWatchShiftStatus(w, now) })).find((x) => x.s?.state === "on");
  const night = onDuty?.s?.current?.startTime === "18:00";
  // web-design-palette: the same shift-state accent as the home hero
  const accent = onDuty ? (night ? "#818cf8" : "#fbbf24") : "#94a3b8";

  return (
    <div className="relative isolate overflow-hidden bg-chrome text-white">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10 opacity-[0.08] [background-image:linear-gradient(to_right,white_1px,transparent_1px),linear-gradient(to_bottom,white_1px,transparent_1px)] [background-size:36px_36px] [mask-image:radial-gradient(ellipse_at_bottom_left,black,transparent_75%)]"
      />
      <div aria-hidden className="pointer-events-none absolute -bottom-40 -left-24 -z-10 h-[28rem] w-[28rem] rounded-full blur-3xl opacity-25" style={{ background: accent }} />

      <div className="flex h-full flex-col justify-between gap-10 p-6 pt-[max(1.5rem,calc(env(safe-area-inset-top)+0.75rem))] sm:p-10 lg:p-14">
        <div className="flex items-center gap-3">
          <img src="/logo.svg" alt="" width={40} height={40} className="h-10 w-10 rounded-lg ring-1 ring-white/10" />
          <div>
            <div className="text-sm font-semibold">The Station Hub</div>
            <div className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-white/60">B10 Springburn</div>
          </div>
        </div>

        <div className={cn(!clockOnPhone && "max-lg:hidden")}>
          <div className="font-mono text-6xl font-medium tabular-nums tracking-tight sm:text-7xl lg:text-8xl">
            {now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
          </div>
          <div className="mt-2 text-base text-white/60">
            {now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
          </div>
          {onDuty && (
            <div className="mt-6 inline-flex items-center gap-2.5 rounded-full bg-white/10 px-3 py-1.5 text-sm ring-1 ring-white/10">
              <span className="relative flex h-2 w-2">
                {/* web-design-ok: on-shift-now marker, driven by the clock */}
                <span className="absolute inline-flex h-full w-full animate-ping motion-reduce:animate-none rounded-full opacity-75" style={{ background: accent }} />
                <span className="relative inline-flex h-2 w-2 rounded-full" style={{ background: accent }} />
              </span>
              <span className="text-white/70">On duty now</span>
              <span className="font-semibold">{onDuty.w} Watch, {onDuty.s?.current?.shiftType}</span>
            </div>
          )}
        </div>

        <p className="hidden max-w-sm text-sm text-white/60 lg:block">
          Crewing, tasks, handovers and calendars for every watch, on your phone or a station computer.
        </p>
      </div>
    </div>
  );
}

export function SignedOutPage({ title, about, clockOnPhone = false, children }: {
  title: ReactNode;
  /** A line or two under the title: what to do here, or what's happened. */
  about: ReactNode;
  /** A phone shows the clock only on the sign-in page, where there's room for it. */
  clockOnPhone?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="grid min-h-dvh bg-page max-lg:grid-rows-[auto_1fr] lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
      <StationSide clockOnPhone={clockOnPhone} />
      <main className="flex items-start justify-center px-6 pb-10 pt-8 sm:px-10 sm:pt-14 lg:items-center lg:py-10">
        <div className="w-full max-w-sm">
          <h1 className="text-balance text-2xl font-semibold tracking-tight">{title}</h1>
          <div className="mt-1.5 text-pretty text-sm text-muted-foreground">{about}</div>
          <div className="mt-7">{children}</div>
        </div>
      </main>
    </div>
  );
}

/** What went wrong, said by the form it's about rather than in a notice across the top. */
export function FormProblem({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="flex gap-2.5 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-3 text-sm text-destructive">
      <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** A password box with a button to see what's been typed. Goes inside a Field, like any other box. */
export function PasswordBox({ className, ...props }: ComponentProps<typeof Input>) {
  const [shown, setShown] = useState(false);
  return (
    <div className="relative">
      {/* A phone would start a shown password with a capital letter, or "correct" it. */}
      <Input {...props} type={shown ? "text" : "password"} autoCapitalize="none" autoCorrect="off" spellCheck={false} className={cn("h-11 pr-11", className)} />
      <button
        type="button"
        onClick={() => setShown((s) => !s)}
        aria-label={shown ? "Hide the password" : "Show the password"}
        className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-r-lg text-muted-foreground transition-colors hover:text-foreground"
      >
        {shown ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
}
