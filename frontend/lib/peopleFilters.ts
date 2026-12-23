// People opens on the filters you last left it on (John, 17 Nov 2026), on any
// computer or phone (23 Dec 2026, see lib/usePageSettings). A link that carries
// filters of its own still wins.

export interface PeopleFilters {
  status: "all" | "active" | "inactive";
  watch: string[];
  rank: string[];
  skills: string[];
  driverPathway: string;
  station: string;
  sortBy: string;
  sortDir: "asc" | "desc";
}

export const DEFAULT_PEOPLE_FILTERS: PeopleFilters = {
  status: "all", watch: [], rank: [], skills: [], driverPathway: "", station: "", sortBy: "watch", sortDir: "asc",
};

const FILTER_PARAMS = ["status", "watch", "rank", "skills", "driverPathway", "station", "sortBy", "sortDir"];
const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x !== "") : []);
const text = (v: unknown): string => (typeof v === "string" ? v : "");

/** What was kept, tidied: anything missing or odd falls back to the default. */
export function tidyFilters(kept: unknown): PeopleFilters | null {
  if (!kept || typeof kept !== "object" || Array.isArray(kept)) return null;
  const o = kept as Record<string, unknown>;
  return {
    status: o.status === "active" || o.status === "inactive" ? o.status : "all",
    watch: list(o.watch), rank: list(o.rank), skills: list(o.skills),
    driverPathway: text(o.driverPathway), station: text(o.station),
    sortBy: text(o.sortBy) || "watch",
    sortDir: o.sortDir === "desc" ? "desc" : "asc",
  };
}

/** The filters in a link ("/people?watch=Blue"), or null when it carries none. */
export function filtersFromUrl(params: URLSearchParams): PeopleFilters | null {
  if (!FILTER_PARAMS.some((k) => params.has(k))) return null;
  const many = (k: string) => (params.get(k) ?? "").split(",").filter(Boolean);
  return tidyFilters({
    status: params.get("status"), watch: many("watch"), rank: many("rank"), skills: many("skills"),
    driverPathway: params.get("driverPathway"), station: params.get("station"),
    sortBy: params.get("sortBy"), sortDir: params.get("sortDir"),
  });
}

/**
 * Until someone has changed anything: their own station and their own watch
 * (on a phone the whole station is 39 cards before you reach your crew). From
 * then on it's whatever they last left, "all stations" included.
 */
export const startingFilters = (watch: string | null | undefined, station: string | null | undefined): PeopleFilters => ({
  ...DEFAULT_PEOPLE_FILTERS, watch: watch ? [watch] : [], station: station ?? "",
});
