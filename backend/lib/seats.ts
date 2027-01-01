// The seats on each pump, in the order they're read out at roll call, and who
// is in them: one list for the crewing board, Home and the roll call sheet.
// Both pumps have the same five, but B10P2 can ride with four.
//
// No database, so the pages use it too ("~backend/lib/seats").

export type Pump = "b10p1" | "b10p2";
export type SeatRole = "oic" | "driver" | "ba" | "baeco";

/** One seat: BA1 is the first "ba" and BA2 is the second. Every other is the only one of its name. */
export interface SeatPlace {
  pump: Pump;
  role: SeatRole;
  n: number;
}

export interface PumpSeat {
  role: SeatRole;
  /** Which seat of that role: 2 for BA2, 1 for the rest. */
  n: number;
  label: string;
  /** The same in a narrow column. */
  short: string;
  required: boolean;
}

export const PUMPS: readonly Pump[] = ["b10p1", "b10p2"];

const four: PumpSeat[] = [
  { role: "oic", n: 1, label: "OIC", short: "OIC", required: true },
  { role: "driver", n: 1, label: "Driver", short: "Driver", required: true },
  { role: "ba", n: 1, label: "BA1", short: "BA1", required: true },
  { role: "ba", n: 2, label: "BA2", short: "BA2", required: true },
];

export const SEATS: Record<Pump, readonly PumpSeat[]> = {
  b10p1: [...four, { role: "baeco", n: 1, label: "BA Entry Control", short: "BA ECO", required: true }],
  b10p2: [...four, { role: "baeco", n: 1, label: "BA Entry Control (Optional)", short: "BA ECO", required: false }],
};

/** "BA1 on B10P2" */
export const seatName = ({ pump, role, n }: SeatPlace): string =>
  `${SEATS[pump].find((s) => s.role === role && s.n === n)?.short ?? role} on ${pump.toUpperCase()}`;

/**
 * A pump's crew put in its seats, in order. Somebody with a numbered seat has
 * that one. Anyone without a number (saved before seats had them) fills what's
 * free, first come, first served. `spare` is whoever's left over: second in a
 * seat for one, and they still have to show.
 */
export function seatCrew<E extends { crew_role: string; seat?: number | null }>(
  crew: readonly E[],
  seats: readonly PumpSeat[],
): { seated: (E | undefined)[]; spare: E[] } {
  const spare = [...crew];
  const take = (fits: (e: E) => boolean) => {
    const i = spare.findIndex(fits);
    return i < 0 ? undefined : spare.splice(i, 1)[0];
  };
  const seated = seats.map(({ role, n }) => take((e) => e.crew_role === role && e.seat === n));
  seats.forEach(({ role }, i) => { seated[i] ??= take((e) => e.crew_role === role && !e.seat); });
  return { seated, spare };
}
