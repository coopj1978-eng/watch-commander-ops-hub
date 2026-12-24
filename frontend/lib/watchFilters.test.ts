import { describe, expect, it } from "vitest";
import { hydrantFilterFromUrl, planFor, tidyHydrantFilter, tidyTrainingFilter, trainingFilterFromUrl, trainingLink } from "./watchFilters";
import { watchNamed } from "./watches";

const link = (search: string) => new URLSearchParams(search);

it("a watch is known by its name, however it's typed", () => {
  expect(["Blue", "blue", " AMBER "].map(watchNamed)).toEqual(["Blue", "Blue", "Amber"]);
  for (const odd of ["", "Purple", null, undefined, 3, ["Blue"]]) expect(watchNamed(odd)).toBe("");
});

describe("Training's watch", () => {
  it("comes back as it was left, every watch's included", () => {
    expect(tidyTrainingFilter({ watch: "Green" })).toEqual({ watch: "Green" });
    expect(tidyTrainingFilter({ watch: "" })).toEqual({ watch: "" });
    expect(tidyTrainingFilter({ watch: "Purple" })).toEqual({ watch: "" });
    for (const odd of [null, "Green", ["Green"]]) expect(tidyTrainingFilter(odd)).toBeNull();
  });
  it("a session's link shows its own watch, and a plain link doesn't ask for anything", () => {
    expect(trainingFilterFromUrl(link("watch=Red"))).toEqual({ watch: "Red" });
    for (const other of ["", "watch=", "watch=Purple"]) expect(trainingFilterFromUrl(link(other))).toBeNull();
    expect(["blue", "White", null, undefined, "", "Purple"].map(trainingLink)).toEqual(["/training?watch=Blue", "/training?watch=White", "/training", "/training", "/training", "/training"]);
  });
  it("a watch left on from last time never decides whose calendar a new session goes on", () => {
    expect(planFor("Blue", "Red", false)).toBe("Blue");
    expect(planFor("Blue", "Red", true)).toBe("Red");
    expect(planFor("Blue", "", true)).toBe("Blue");
    // No watch of their own: the one they're looking at, or none to start with.
    expect(planFor(null, "Red", false)).toBe("Red");
    expect(planFor(undefined, "", true)).toBe("");
  });
});

describe("what Hydrants shows", () => {
  it("comes back as it was left", () => {
    expect(tidyHydrantFilter({ show: "todo", watch: "" })).toEqual({ show: "todo", watch: "" });
    expect(tidyHydrantFilter({ show: "gone", watch: "red" })).toEqual({ show: "all", watch: "Red" });
    for (const odd of [undefined, "todo", ["todo"]]) expect(tidyHydrantFilter(odd)).toBeNull();
  });
  it("the year is never kept, so it opens on this one", () => {
    expect(tidyHydrantFilter({ show: "done", watch: "", year: 2025 })).toEqual({ show: "done", watch: "" });
  });
  it("Home's faults link shows the faults; a watch or a year in a link isn't a filter", () => {
    expect(hydrantFilterFromUrl(link("show=faults"))).toEqual({ show: "faults", watch: "" });
    for (const other of ["", "show=gone", "watch=Red&year=2025"]) expect(hydrantFilterFromUrl(link(other))).toBeNull();
  });
});
