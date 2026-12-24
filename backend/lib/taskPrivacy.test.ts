import { describe, expect, it } from "vitest";
import { isPlainTask, onlyMeAfterChange, onlyMeOnCreate, taskVisibleSql, type TaskBefore } from "./taskPrivacy";

// John, Dec 2026: "when a user I assign a task to myself I would like it only
// to appear to me, but if don't assign it to anyone then it appears for all to
// see."

describe("a new task", () => {
  it("given to yourself is only for you", () => {
    expect(onlyMeOnCreate({ assignee: "john" }, "john")).toBe(true);
  });

  it("for nobody, or for somebody else, is for everyone to see", () => {
    expect(onlyMeOnCreate({ assignee: null }, "john")).toBe(false);
    expect(onlyMeOnCreate({ assignee: undefined }, "john")).toBe(false);
    expect(onlyMeOnCreate({ assignee: "" }, "")).toBe(false);
    expect(onlyMeOnCreate({ assignee: "iain" }, "john")).toBe(false);
  });

  it("made by the calendar, an inspection or a station check is the watch's work", () => {
    expect(onlyMeOnCreate({ assignee: "john", source_type: "hfsv" }, "john")).toBe(false);
    expect(onlyMeOnCreate({ assignee: "john", source_type: "template" }, "john")).toBe(false);
    expect(onlyMeOnCreate({ assignee: "john", calendar_event_id: 201 }, "john")).toBe(false);
  });
});

describe("isPlainTask", () => {
  it("is one somebody typed in", () => {
    expect(isPlainTask({})).toBe(true);
    expect(isPlainTask({ source_type: null, calendar_event_id: null })).toBe(true);
    expect(isPlainTask({ source_type: "template" })).toBe(false);
    expect(isPlainTask({ calendar_event_id: 5 })).toBe(false);
  });
});

describe("changing a task", () => {
  const task = (over: Partial<TaskBefore> = {}): TaskBefore => ({
    only_me: false, assigned_to_user_id: null, assigned_by: "john", watch_unit: "Blue",
    source_type: null, calendar_event_id: null, ...over,
  });
  const mine = (over: Partial<TaskBefore> = {}) => task({ only_me: true, assigned_to_user_id: "john", ...over });

  it("your own task becomes private once you put your name on it", () => {
    expect(onlyMeAfterChange(task(), { assignee: "john" }, "john")).toBe(true);
  });

  it("taking your name off puts it back for everyone", () => {
    expect(onlyMeAfterChange(mine(), { assignee: null }, "john")).toBe(false);
  });

  it("giving it to somebody else shares it", () => {
    expect(onlyMeAfterChange(mine(), { assignee: "iain" }, "john")).toBe(false);
  });

  it("a job somebody else put up stays on the board with your name on it", () => {
    expect(onlyMeAfterChange(task({ assigned_by: "iain" }), { assignee: "john" }, "john")).toBe(false);
  });

  it("a WC handing a task back to the person who made it still sees it", () => {
    // Made by a firefighter, given to them by the WC: not the firefighter's doing.
    expect(onlyMeAfterChange(task({ assigned_by: "ff" }), { assignee: "ff" }, "john")).toBe(false);
  });

  it("the watch's own work is never private", () => {
    expect(onlyMeAfterChange(task({ source_type: "station_event", calendar_event_id: 201 }), { assignee: "john" }, "john")).toBe(false);
    expect(onlyMeAfterChange(task({ source_type: "template" }), { assignee: "john" }, "john")).toBe(false);
  });

  it("everything else leaves it as it was", () => {
    expect(onlyMeAfterChange(mine(), {}, "john")).toBe(true);
    expect(onlyMeAfterChange(task({ assigned_to_user_id: "john" }), {}, "john")).toBe(false);
    // Saving the same person again isn't a change (an older shared one stays shared).
    expect(onlyMeAfterChange(task({ assigned_to_user_id: "john" }), { assignee: "john" }, "john")).toBe(false);
    expect(onlyMeAfterChange(mine(), { assignee: "john" }, "john")).toBe(true);
  });

  it("moving it to another watch puts it on that watch's board", () => {
    expect(onlyMeAfterChange(mine(), { watch: "Red" }, "john")).toBe(false);
    expect(onlyMeAfterChange(mine(), { watch: "blue" }, "john")).toBe(true); // its own watch
    expect(onlyMeAfterChange(mine(), { watch: null }, "john")).toBe(true);
    expect(onlyMeAfterChange(mine(), { watch: "" }, "john")).toBe(true);
  });
});

describe("taskVisibleSql", () => {
  it("lets through what's shared, and your own, but no old handover card", () => {
    expect(taskVisibleSql("$5")).toBe("((NOT t.only_me OR t.assigned_to_user_id = $5) AND t.source_type IS DISTINCT FROM 'handover')");
    expect(taskVisibleSql("$1", "")).toBe("((NOT only_me OR assigned_to_user_id = $1) AND source_type IS DISTINCT FROM 'handover')");
  });
});
