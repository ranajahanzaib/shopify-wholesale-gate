import { describe, expect, it } from "vitest";
import { formatDecisionTime } from "../../app/services/metrics";

describe("decision time", () => {
  it("represents missing and short durations without rounding them to zero hours", () => {
    expect(formatDecisionTime(null)).toBe("—");
    expect(formatDecisionTime(15)).toBe("<1 min");
    expect(formatDecisionTime(1800)).toBe("30 min");
    expect(formatDecisionTime(5400)).toBe("1.5 h");
  });
});
