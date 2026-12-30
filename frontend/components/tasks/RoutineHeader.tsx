import { Moon } from "lucide-react";
import { DAY_NAMES, ruleLabel } from "@/lib/routineRules";
import { getCoverStyle } from "@/lib/taskLabels";

// web-design-palette-file: each day's header colours and patterns are a fixed palette, drawn on purpose
// The header on a routine card (Nov 2026). John's Trello cards carry picture
// headers — "Monday" in big letters on a coloured background — so the crew
// can tell the days and the weekly / monthly cards apart at a glance. The app
// draws them: each day has its own colours, monthly cards add stripes and
// quarterly ones dots, and the label says which week it's for. A card with
// its own picture or colour (set in the planner or on the card) shows that
// behind the same words, darkened at the foot so they stay readable.

const DAY_COLOURS: Record<string, [string, string]> = {
  MO: ["#ea580c", "#f59e0b"],
  TU: ["#15803d", "#84cc16"],
  WE: ["#0369a1", "#22d3ee"],
  TH: ["#6d28d9", "#d946ef"],
  FR: ["#be123c", "#fb7185"],
  SA: ["#0f766e", "#2dd4bf"],
  SU: ["#3730a3", "#818cf8"],
  every: ["#1e293b", "#475569"],
};

const PATTERN: Record<string, string> = {
  // Facets, a nod to the low-poly backgrounds on the Trello headers.
  weekly: "linear-gradient(115deg, rgba(255,255,255,.18) 0 28%, rgba(255,255,255,0) 28% 56%, rgba(0,0,0,.10) 56% 78%, rgba(255,255,255,.06) 78%)",
  first: "repeating-linear-gradient(135deg, rgba(255,255,255,.16) 0 9px, rgba(255,255,255,0) 9px 18px)",
  last: "repeating-linear-gradient(135deg, rgba(255,255,255,.16) 0 9px, rgba(255,255,255,0) 9px 18px)",
  "quarter-last": "radial-gradient(rgba(255,255,255,.32) 1.6px, rgba(255,255,255,0) 1.8px) 0 0 / 12px 12px",
};

/** The header's background: its own colours and pattern, or the card's cover under a shade. */
function headerBackground(cover: string | null | undefined, pattern: string, a: string, b: string): string {
  const own = getCoverStyle(cover ?? undefined);
  return own
    ? `linear-gradient(to top, rgba(0,0,0,.5), rgba(0,0,0,.08) 75%), ${own.background}`
    : `${pattern}, linear-gradient(135deg, ${a}, ${b})`;
}

export function RoutineHeader({
  slot, rule, name, cover, height = 72, radius = 11,
}: {
  /** 'every' or e.g. 'MO-day' / 'MO-night'. */
  slot: string;
  rule?: string | null;
  /** The card's name — the big text on every-shift cards. */
  name?: string;
  /** The card's own colour or picture, shown behind the words. */
  cover?: string | null;
  height?: number;
  radius?: number;
}) {
  const every = slot === "every";
  const [dayKey, shift] = every ? ["every", null] : slot.split("-");
  const [a, b] = DAY_COLOURS[dayKey] ?? DAY_COLOURS.every;
  const night = shift === "night";
  const big = every ? (name ?? "Every shift").replace(/^Start of shift\s*[–-]\s*/i, "") : `${DAY_NAMES[dayKey] ?? ""}${night ? " night" : ""}`;
  const small = every ? "Every shift" : ruleLabel(rule, dayKey, height < 60);
  const compact = height < 60;

  return (
    <div
      aria-hidden
      style={{
        // At least this tall, and taller when a narrow card wraps the label
        // ("Monthly · 1st Tue") rather than cutting off its first line.
        position: "relative", minHeight: height, borderRadius: radius, overflow: "hidden", flex: "none",
        background: headerBackground(cover, PATTERN[rule ?? "weekly"] ?? PATTERN.weekly, a, b),
        color: "#fff", display: "flex", flexDirection: "column", justifyContent: "flex-end",
        padding: compact ? "6px 10px" : "8px 12px",
      }}
    >
      {night && <div style={{ position: "absolute", inset: 0, background: "rgba(2,6,23,.38)" }} />}
      {night && <Moon className="h-4 w-4" style={{ position: "absolute", top: 8, right: 10, opacity: 0.85 }} />}
      <span
        className="cal-mono"
        style={{
          position: "relative", alignSelf: "flex-start", fontSize: compact ? 10 : 11, fontWeight: 700, letterSpacing: ".1em",
          textTransform: "uppercase", padding: "2px 6px", borderRadius: 5, background: "rgba(0,0,0,.28)", marginBottom: compact ? 2 : 4,
        }}
      >
        {small}
      </span>
      {/* A line tall enough for the tail of the "y", and one that mustn't
          shrink: it's cut off for "…" on a long name, so squeezed into the
          header it cut "Monday" to "Mondav". */}
      <span
        style={{
          position: "relative", flexShrink: 0, fontSize: compact ? 17 : 26, fontWeight: 800, letterSpacing: "-.02em", lineHeight: 1.25,
          textShadow: "0 1px 2px rgba(0,0,0,.25)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
        }}
      >
        {big}
      </span>
    </div>
  );
}

// A station reference's duty card (Nov 2026): the reference number in big
// type on its colour from the station standards sheet, and which period it's
// for — "Monthly · November", "Quarterly · Q3 Oct–Dec", "Annual · 2026" (it
// comes up on the period's last tour, which can run into the next one).
// 0 is a quarterly card that isn't a reference's, like the report to the SC: it
// comes round on the watches' last tours the same way, and has its own name on it.
const REF_COLOURS: Record<number, [string, string]> = {
  0: ["#334155", "#94a3b8"],
  1: ["#5b4bb7", "#a78bfa"],
  2: ["#a16207", "#eab308"],
  3: ["#57534e", "#a8a29e"],
  4: ["#1d4ed8", "#38bdf8"],
  5: ["#c2410c", "#fdba74"],
};

function periodLabel(cadence: string | undefined, period: string | undefined): string {
  if (!period) return cadence ?? "";
  const [y, m] = period.split("-").map(Number);
  const month = (n: number, style: "long" | "short") => new Date(y, n - 1, 1).toLocaleDateString("en-GB", { month: style });
  if (cadence === "monthly") return `Monthly · ${month(m, "long")}`;
  // SFRS financial quarters: Q1 = Apr–Jun … Q4 = Jan–Mar.
  if (cadence === "quarterly") return `Quarterly · Q${m >= 4 ? (m - 1) / 3 : 4} ${month(m, "short")}–${month(m + 2, "short")}`;
  return `Annual · ${y}`;
}

export function ReferenceHeader({
  refNo, cadence, period, name = "", cover, height = 72, radius = 11,
}: { refNo: number; cadence?: string; /** First day of the month / quarter / year, e.g. "2026-10-01". */ period?: string; /** The card's name: the big words when it isn't a reference's. */ name?: string; cover?: string | null; height?: number; radius?: number }) {
  const [a, b] = REF_COLOURS[refNo] ?? REF_COLOURS[3];
  // The label above already says how often: "Quarterly report to the SC" is "Report to the SC".
  const own = name.replace(/^quarterly\s+/i, "");
  const compact = height < 60;
  return (
    <div
      aria-hidden
      style={{
        position: "relative", height, borderRadius: radius, overflow: "hidden", flex: "none", color: "#fff",
        background: headerBackground(cover, PATTERN[cadence === "monthly" ? "first" : cadence === "quarterly" ? "quarter-last" : "weekly"], a, b),
        display: "flex", flexDirection: "column", justifyContent: "flex-end", padding: compact ? "6px 10px" : "8px 12px",
      }}
    >
      <span
        className="cal-mono"
        style={{
          position: "relative", alignSelf: "flex-start", fontSize: 11, fontWeight: 700, letterSpacing: ".1em",
          textTransform: "uppercase", padding: "2px 6px", borderRadius: 5, background: "rgba(0,0,0,.28)", marginBottom: compact ? 2 : 4,
        }}
      >
        {periodLabel(cadence, period)}
      </span>
      <span
        style={{
          position: "relative", flexShrink: 0, fontSize: compact ? 17 : 26, fontWeight: 800, letterSpacing: "-.02em", textShadow: "0 1px 2px rgba(0,0,0,.25)",
          // A name can be long, and has tails a tighter line would cut: its line is
          // taller, and takes up no more room.
          ...(refNo === 0 ? { lineHeight: 1.25, margin: "-.1em 0", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } : { lineHeight: 1.05 }),
        }}
      >
        {refNo === 0 ? own.charAt(0).toUpperCase() + own.slice(1) : `Reference ${refNo}`}
      </span>
    </div>
  );
}
