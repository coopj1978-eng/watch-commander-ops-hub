import { describe, expect, it } from "vitest";
import { TRAINING_TYPES, trainingTitle } from "~backend/lib/assistantRules";
import { TRAINING_TYPE_LABELS } from "./trainingTypes";

describe("kinds of training", () => {
  it("are called the same on the page, on the calendar and by the assistant", () => {
    expect(TRAINING_TYPES).toEqual(TRAINING_TYPE_LABELS);
  });
  it("never show the hub's own code in a title", () => {
    expect(trainingTitle("station_drill", "Pump drill")).toBe("Station drill: Pump drill");
    expect(trainingTitle("other", "Tour of the control room")).toBe("Tour of the control room");
    expect(trainingTitle("something_new", "Rope work")).toBe("Rope work");
  });
});
