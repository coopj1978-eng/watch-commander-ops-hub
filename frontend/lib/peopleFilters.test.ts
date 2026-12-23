import { describe, expect, it } from "vitest";
import { DEFAULT_PEOPLE_FILTERS, filtersFromUrl, startingFilters, tidyFilters } from "./peopleFilters";
import { DEFAULT_PEOPLE_COLUMNS, PEOPLE_COLUMNS, tidyColumns } from "./peopleColumns";

const left = { status: "active", watch: ["Blue"], rank: [], skills: ["BA"], driverPathway: "", station: "", sortBy: "name", sortDir: "desc" };

describe("People's filters", () => {
  it("come back as they were left", () => {
    expect(tidyFilters(left)).toEqual(left);
  });
  it("fall back to the default where something's missing or odd", () => {
    expect(tidyFilters({ status: "odd", watch: "Blue", sortDir: 3 })).toEqual(DEFAULT_PEOPLE_FILTERS);
    for (const odd of [null, undefined, "Blue", 3, ["Blue"]]) expect(tidyFilters(odd)).toBeNull();
  });
  it("can come from a link", () => {
    expect(filtersFromUrl(new URLSearchParams("watch=Red,Green"))).toEqual({ ...DEFAULT_PEOPLE_FILTERS, watch: ["Red", "Green"] });
    expect(filtersFromUrl(new URLSearchParams("status=active&sortBy=name&sortDir=desc"))).toMatchObject({ status: "active", sortBy: "name", sortDir: "desc" });
  });
  it("a search, or an alert from Home, isn't a filter", () => {
    expect(filtersFromUrl(new URLSearchParams("search=driver"))).toBeNull();
    expect(filtersFromUrl(new URLSearchParams("certs=expired"))).toBeNull();
    expect(filtersFromUrl(new URLSearchParams(""))).toBeNull();
  });
  it("the address and what's kept say the same thing the same way, so going back isn't taken for a new link", () => {
    expect(JSON.stringify(filtersFromUrl(new URLSearchParams("sortDir=desc&sortBy=name&skills=BA&watch=Blue&status=active")))).toBe(JSON.stringify(tidyFilters({ ...left })));
  });
  it("start on your own watch and station until you change something", () => {
    expect(startingFilters("Blue", "B10 Springburn")).toEqual({ ...DEFAULT_PEOPLE_FILTERS, watch: ["Blue"], station: "B10 Springburn" });
    expect(startingFilters(undefined, null)).toEqual(DEFAULT_PEOPLE_FILTERS);
  });
});

describe("People's columns", () => {
  it("come back as they were chosen", () => {
    const chosen = { ...DEFAULT_PEOPLE_COLUMNS, absence: false, lastConversation: false, niNumber: true };
    expect(tidyColumns(JSON.parse(JSON.stringify(chosen)))).toEqual(chosen);
  });
  it("a column added since shows as it does for everyone, and one that's gone is dropped", () => {
    expect(tidyColumns({ skills: false, shoeSize: true })).toEqual({ ...DEFAULT_PEOPLE_COLUMNS, skills: false });
  });
  it("the name always shows", () => {
    expect(tidyColumns({ name: false })?.name).toBe(true);
  });
  it("every column in the box is in the table's list", () => {
    expect(["name", ...PEOPLE_COLUMNS.map(([key]) => key)].sort()).toEqual(Object.keys(DEFAULT_PEOPLE_COLUMNS).sort());
    for (const odd of [null, "all", ["skills"]]) expect(tidyColumns(odd)).toBeNull();
  });
});
