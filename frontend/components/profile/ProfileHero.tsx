import type { ReactNode } from "react";
import { Mail, MessageSquare, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { shiftDisplay, getWatchShiftStatus } from "@/lib/shiftRota";

// The top of a person's profile (Nov 2026 redesign): who they are, where
// their watch is on the rota right now, one-tap Call / Text / Email for the
// WC on a phone, and a strip of the facts a WC checks most — each one opens
// the tab it comes from. Neutral throughout; amber and red only for things
// that need attention ("colour only for problems").

// web-design-palette: the five watch colours
const WATCH_RING: Record<string, string> = {
  Green: "#16a34a",
  Red: "#dc2626",
  White: "#cbd5e1",
  Blue: "#2563eb",
  Amber: "#f59e0b",
};

export type FactTone = "neutral" | "warning" | "critical";

export interface ProfileFact {
  key: string;
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  tone?: FactTone;
  onClick?: () => void;
}

export interface ProfileFlag {
  key: string;
  label: string;
  tone?: FactTone;
}

const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).map((p) => p[0]).slice(0, 2).join("").toUpperCase() || "?";

export function ProfileHero({
  name, rank, watch, station, serviceNumber, phone, email, flags, facts, factsOnPhone = true, menu, own,
}: {
  name: string;
  rank?: string | null;
  watch?: string | null;
  station?: string | null;
  serviceNumber?: string | null;
  phone?: string | null;
  email?: string | null;
  flags: ProfileFlag[];
  facts: ProfileFact[];
  /** Leave the figures out on a phone (still shown on a computer). */
  factsOnPhone?: boolean;
  /** Extra actions (e.g. the admin's invite / reset links), shown as a ⋯ menu. */
  menu?: ReactNode;
  /** Your own profile: no Call / Text / Email — you don't ring yourself. */
  own?: boolean;
}) {
  const shift = watch ? shiftDisplay(watch) : null;
  const onShift = watch ? getWatchShiftStatus(watch)?.state === "on" : false;
  const tel = phone?.replace(/[^\d+]/g, "");

  return (
    <section aria-label={`${name}'s profile`} className="relative overflow-hidden rounded-2xl border border-border/70 bg-card shadow-card">
      <div className="flex flex-col gap-4 p-4 sm:p-6 md:flex-row md:items-center">
        <div className="flex min-w-0 flex-1 items-center gap-4">
          <div
            aria-hidden
            className="grid h-16 w-16 shrink-0 place-items-center rounded-full bg-brand-soft text-xl font-semibold tracking-tight text-brand-strong sm:h-20 sm:w-20 sm:text-2xl"
            style={{ boxShadow: `0 0 0 3px var(--card), 0 0 0 6px ${WATCH_RING[watch ?? ""] ?? "transparent"}` }}
          >
            {initials(name)}
          </div>
          {/* On a phone the ⋯ menu sits in the corner, so the name leaves it room. */}
          <div className="min-w-0 flex-1">
            <h1 className={cn("text-2xl font-semibold leading-tight tracking-tight sm:text-3xl", menu && "max-md:pr-10")}>{name}</h1>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-sm">
              {rank && <span className="font-medium">{rank}</span>}
              {watch && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-border/70 px-2 py-0.5 text-xs font-medium">
                  <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: WATCH_RING[watch] ?? "currentColor" }} />
                  {watch} Watch
                </span>
              )}
              {shift && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                  {/* web-design-ok: on shift right now, driven by the clock */}
                  {onShift && <span aria-hidden className="h-1.5 w-1.5 animate-pulse rounded-full bg-foreground motion-reduce:animate-none" />}
                  <span className="whitespace-nowrap font-medium text-foreground">{onShift ? `On shift, ${shift.main}` : shift.main}</span>
                  {/* Not on a tablet held upright: the buttons beside it leave no room. */}
                  {shift.sub && <span className="hidden whitespace-nowrap sm:max-md:inline lg:inline">{shift.sub}</span>}
                </span>
              )}
              {flags.map((f) => (
                <span
                  key={f.key}
                  className={cn(
                    "rounded-full px-2 py-0.5 text-xs font-medium",
                    f.tone === "critical" ? "bg-red-500/10 text-destructive"
                      : f.tone === "warning" ? "bg-amber-500/10 text-warning"
                      : "bg-muted text-foreground"
                  )}
                >
                  {f.label}
                </span>
              ))}
            </div>
            {(serviceNumber || station) && (
              <p className="mt-1.5 text-sm text-muted-foreground">
                {[serviceNumber && `Service number ${serviceNumber}`, station].filter(Boolean).join(", ")}
              </p>
            )}
          </div>
        </div>

        {(!own || menu) && (
          <div className="flex items-center gap-2">
            {!own && (
              <>
                <QuickAction href={tel ? `tel:${tel}` : undefined} icon={<Phone />} label="Call" />
                <QuickAction href={tel ? `sms:${tel}` : undefined} icon={<MessageSquare />} label="Text" />
                <QuickAction href={email ? `mailto:${email}` : undefined} icon={<Mail />} label="Email" />
              </>
            )}
            {menu && <div className="max-md:absolute max-md:right-1.5 max-md:top-1.5">{menu}</div>}
          </div>
        )}
      </div>

      {facts.length > 0 && (
        <dl className={cn("@container flex flex-wrap gap-px border-t border-border/60 bg-border/60", !factsOnPhone && "max-md:hidden")}>
          {facts.map((f) => <Fact key={f.key} fact={f} width={A_ROW[facts.length] ?? "basis-[150px]"} />)}
        </dl>
      )}
    </section>
  );
}

function QuickAction({ href, icon, label }: { href?: string; icon: ReactNode; label: string }) {
  const cls = "min-w-0 flex-1 rounded-xl px-2 max-md:gap-1.5 md:flex-none md:px-3";
  return href ? (
    <Button asChild variant="outline" size="lg" className={cls}><a href={href}>{icon}{label}</a></Button>
  ) : (
    <Button variant="outline" size="lg" disabled className={cn(cls, "disabled:pointer-events-auto disabled:cursor-not-allowed")} title={`No ${label === "Email" ? "email" : "phone number"} on file`}>{icon}{label}</Button>
  );
}

/** How wide each fact starts, by how many there are, so the rows come out even: six go 2, 3 or 6 to a row, never 4 and 2. */
const A_ROW: Record<number, string> = {
  6: "basis-[40%] @lg:basis-[28%] @4xl:basis-[14%]",
  5: "basis-[40%] @3xl:basis-[17%]",
  4: "basis-[40%] @xl:basis-[21%]",
};

function Fact({ fact, width }: { fact: ProfileFact; width: string }) {
  const body = (
    <>
      <dt className="text-xs font-medium text-muted-foreground">{fact.label}</dt>
      <dd
        className={cn(
          "mt-1 text-lg font-semibold tabular-nums leading-tight",
          fact.tone === "critical" ? "text-destructive" : fact.tone === "warning" ? "text-warning" : "text-foreground"
        )}
      >
        {fact.value}
      </dd>
      {fact.sub && <dd className="mt-0.5 truncate text-xs text-muted-foreground">{fact.sub}</dd>}
    </>
  );
  const cls = cn(
    // Each fact grows to fill its row, so the 1px gaps read as dividers whatever the count.
    "relative flex min-w-0 grow flex-col bg-card px-4 py-3 text-left",
    width,
    fact.tone && fact.tone !== "neutral" && "before:absolute before:inset-y-3 before:left-0 before:w-[3px] before:rounded-r",
    fact.tone === "critical" && "before:bg-red-500",
    fact.tone === "warning" && "before:bg-amber-500"
  );
  return fact.onClick ? (
    <button type="button" onClick={fact.onClick} className={cn(cls, "transition-colors hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none")}>{body}</button>
  ) : (
    <div className={cls}>{body}</div>
  );
}
