import { useState, type CSSProperties, type ReactNode } from "react";

import { useUserRole } from "@/lib/rbac";
import { RotateCcw, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";

// WC home
import { HomeTop }                from "@/components/home/RollCallHome";
import { WCAlertBanner }          from "@/components/WCAlertBanner";
import { BulletinsTile }          from "@/components/BulletinsTile";
import { PolicyAcksTile }         from "@/components/PolicyAcksTile";
import { ComingUp }               from "@/components/home/ComingUp";
import { TargetRings }            from "@/components/home/TargetRings";
import { OurReference }           from "@/components/home/OurReference";
import { PulseTiles }             from "@/components/home/PulseTiles";
import { QuickDial }              from "@/components/home/QuickDial";
import { CrewOnWatchTable }       from "@/components/CrewOnWatchTable";
import { WCSkillsExpiryWidget }   from "@/components/WCSkillsExpiryWidget";

// CC widgets
import { CCDashboard } from "@/components/CCDashboardWidgets";

// Your own balances
import ToilWidget from "@/components/ToilWidget";
import FFH4HBalanceWidget from "@/components/FFH4HBalanceWidget";

// WC H4H widget — reuses the same balance widget since it's user-aware
const WCH4HWidget = FFH4HBalanceWidget;

// ── Role router ───────────────────────────────────────────────────────────────

export default function RoleDashboard() {
  const role = useUserRole();

  // Only WCs land here (App.tsx gives CCs and firefighters their own homes).
  if (role === "WC") return <WatchCommanderDashboard />;
  if (role === "CC") return <CCDashboard />;
  return null;
}

// ── Watch Commander home (Nov 2026 rebuild; bento layout 12 Nov 2026) ─────────
//
// One screen, in the order a WC reads it at the start of a shift:
//   1. the shift now (ShiftHero: clock, countdown, who's riding), or on a
//      phone the roll call sheet and the day's lists (home/RollCallHome);
//   2. four "at a glance" tiles: crew, missed checks, the J4 board, the
//      shift board;
//   3. three columns that fill the width of a desktop screen:
//        Needs you (every alert, ranked) · the crew · our reference
//        the week ahead · your own balances (the shift's running order sat
//        here until 26 Nov 2026 — the hero's "This shift" list replaced it)
//        targets · contacts.
//      John (12 Nov 2026): the old two-column page was stretched, with half
//      the screen empty under a short left column.
//   On a phone it is one column: alerts, then the rest.
// Before this, ~17 cards repeated each other: absence triggers showed three
// times, sickness three times, the handover and HFSV twice each, and the
// 14-day inspections, staffing and KPI tiles duplicated the panels above.
// Cards in the rail and the week ahead can be switched off (per device).

const RAIL_CARDS: { id: string; label: string; about?: string }[] = [
  { id: "pulse", label: "At a glance", about: "Crew, checks, J4 board and shift board" },
  { id: "comingup", label: "Coming up", about: "The next 7 days" },
  { id: "targets", label: "Targets" },
  { id: "reference", label: "Our reference" },
  { id: "crew", label: "Crew" },
  { id: "contacts", label: "Contacts", about: "The top of the Contacts page" },
  { id: "toil", label: "My hours: TOIL" },
  { id: "h4h", label: "My hours: Head for Head" },
  { id: "skills", label: "Skills and renewals", about: "Expiring soon is also in Needs you" },
];
const HIDDEN_DEFAULTS = ["skills"];
const HIDDEN_KEY = "wc-home-hidden";

function useHiddenCards() {
  const [hidden, setHidden] = useState<Set<string>>(() => {
    try {
      const saved = localStorage.getItem(HIDDEN_KEY);
      if (saved) return new Set(JSON.parse(saved) as string[]);
    } catch { /* storage blocked or corrupt — use the defaults */ }
    return new Set(HIDDEN_DEFAULTS);
  });
  const save = (next: Set<string>) => {
    setHidden(next);
    try { localStorage.setItem(HIDDEN_KEY, JSON.stringify([...next])); } catch { /* not saved — fine for this visit */ }
  };
  const toggle = (id: string) => {
    const next = new Set(hidden);
    if (next.has(id)) next.delete(id); else next.add(id);
    save(next);
  };
  const reset = () => {
    try { localStorage.removeItem(HIDDEN_KEY); } catch { /* ignore */ }
    setHidden(new Set(HIDDEN_DEFAULTS));
  };
  return { hidden, toggle, reset };
}

function CustomiseDialog({
  open, onOpenChange, hidden, onToggle, onReset,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  hidden: Set<string>;
  onToggle: (id: string) => void;
  onReset: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent pinned className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Choose your Home cards</DialogTitle>
          <DialogDescription>The shift panel and Needs you always show. Your choice is kept on this device.</DialogDescription>
        </DialogHeader>
        <DialogBody className="py-1">
          <ul className="divide-y divide-border/60">
            {RAIL_CARDS.map((card) => (
              <li key={card.id}>
                <label className="flex min-h-12 cursor-pointer items-center justify-between gap-3 py-2 text-sm">
                  <span>
                    <span className="font-medium">{card.label}</span>
                    {card.about && <span className="block text-[13px] text-muted-foreground">{card.about}</span>}
                  </span>
                  <Switch checked={!hidden.has(card.id)} onCheckedChange={() => onToggle(card.id)} />
                </label>
              </li>
            ))}
          </ul>
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" className="text-muted-foreground sm:mr-auto" onClick={onReset}><RotateCcw /> Back to the usual cards</Button>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * One card's place in the grid. `i` is its turn in the arrival (the cards
 * settle in reading order as the page opens); `order` is its place on a phone.
 */
function Cell({ i, order, children }: { i: number; order: string; children: ReactNode }) {
  return (
    <div className={`bento-item flex min-w-0 flex-col gap-4 ${order}`} style={{ "--i": i } as CSSProperties}>
      {children}
    </div>
  );
}

function WatchCommanderDashboard() {
  const { hidden, toggle, reset } = useHiddenCards();
  const [customising, setCustomising] = useState(false);
  const show = (id: string) => !hidden.has(id);

  return (
    <div className="flex flex-col" style={{ gap: "var(--gap-section)" }}>
      <HomeTop />
      {show("pulse") && <PulseTiles />}

      {/* Three columns on a desktop, two on a small laptop, one on a phone.
          Below lg the columns dissolve (display: contents) and each card
          takes its phone position from its order. */}
      <div className="grid items-start gap-4 lg:grid-cols-2 lg:gap-5 xl:grid-cols-[minmax(0,4fr)_minmax(0,5fr)_minmax(0,3fr)]">
        <div className="flex min-w-0 flex-col gap-4 max-lg:contents lg:gap-5">
          <Cell i={4} order="max-lg:order-1">
            <WCAlertBanner />
            {/* Unread bulletins / unacknowledged policies — only when there's something to chase. */}
            <BulletinsTile />
            <PolicyAcksTile />
          </Cell>
          {show("crew") && <Cell i={7} order="max-lg:order-4"><CrewOnWatchTable /></Cell>}
          {show("reference") && <Cell i={9} order="max-lg:order-6"><OurReference /></Cell>}
        </div>

        <div className="flex min-w-0 flex-col gap-4 max-lg:contents lg:gap-5">
          {/* The running order card came off Home on 26 Nov 2026 (John: it
              duplicated the hero's "This shift" list). */}
          {show("comingup") && <Cell i={8} order="max-lg:order-5"><ComingUp /></Cell>}
          {/* Your own balances under the week ahead: one "My hours" card with
              TOIL and H4H side by side (Dec 2026 — two narrow cards wrapped
              every line). Each still switches off on its own. */}
          {show("toil") ? (
            <Cell i={11} order="max-lg:order-8"><ToilWidget withH4H={show("h4h")} /></Cell>
          ) : show("h4h") ? (
            <Cell i={11} order="max-lg:order-8"><WCH4HWidget /></Cell>
          ) : null}
        </div>

        <aside
          aria-label="Targets and contacts"
          className="grid min-w-0 items-start gap-4 max-lg:contents lg:col-span-2 lg:grid-cols-2 lg:gap-5 xl:col-span-1 xl:flex xl:flex-col xl:items-stretch"
        >
          {show("targets") && <Cell i={6} order="max-lg:order-3"><TargetRings /></Cell>}
          {show("contacts") && <Cell i={10} order="max-lg:order-7"><QuickDial /></Cell>}
          {show("skills") && <Cell i={13} order="max-lg:order-10"><WCSkillsExpiryWidget /></Cell>}
        </aside>
      </div>

      <div className="flex justify-center pb-2">
        <Button variant="outline" onClick={() => setCustomising(true)}>
          <SlidersHorizontal className="text-muted-foreground" />
          Choose your Home cards
        </Button>
      </div>

      <CustomiseDialog open={customising} onOpenChange={setCustomising} hidden={hidden} onToggle={toggle} onReset={reset} />
    </div>
  );
}

