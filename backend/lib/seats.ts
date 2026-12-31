// The seats on each pump, in the order they're read out at roll call, and who
// is in them: one list for the crewing board, Home and the roll call sheet.
// Both pumps have the same five, but B10P2 can ride with four.
//
// No database, so the pages use it too ("~backend/lib/seats").

export type Pump = "b10p1" | "b10p2";
export type SeatRole = "oic" | "driver" | "ba" | "baeco";

export interface PumpSeat {
  role: SeatRole;
  label: string;
  /** The same in a narrow column. */
  short: string;
  required: boolean;
}

export const PUMPS: readonly Pump[] = ["b10p1", "b10p2"];

const four: PumpSeat[] = [
  { role: "oic", label: "OIC", short: "OIC", required: true },
  { role: "driver", label: "Driver", short: "Driver", required: true },
  { role: "ba", label: "BA1", short: "BA1", required: true },
  { role: "ba", label: "BA2", short: "BA2", required: true },
];

export const SEATS: Record<Pump, readonly PumpSeat[]> = {
  b10p1: [...four, { role: "baeco", label: "BA Entry Control", short: "BA ECO", required: true }],
  b10p2: [...four, { role: "baeco", label: "BA Entry Control (Optional)", short: "BA ECO", required: false }],
};

/**
 * A pump's crew put in its seats, in order. The two BA seats fill first come,
 * first served. `spare` is anyone left over: two commanders can each put
 * somebody in the same seat, and both of them have to show.
 */
export function seatCrew<E extends { crew_role: string }>(
  crew: readonly E[],
  seats: readonly PumpSeat[],
): { seated: (E | undefined)[]; spare: E[] } {
  const spare = [...crew];
  const seated = seats.map(({ role }) => {
    const i = spare.findIndex((e) => e.crew_role === role);
    return i < 0 ? undefined : spare.splice(i, 1)[0];
  });
  return { seated, spare };
}
