import { describe, expect, it } from "vitest";

import {
  scoreJobSummary,
  SCORE_MAX_POINTS,
  type ScoreInput,
} from "../../src/lib/crm/priorityScore";

function input(overrides: Partial<ScoreInput> = {}): ScoreInput {
  return {
    title: "Senior Account Manager",
    searchTargetKeyword: "account manager",
    location: "Singapore",
    searchTargetLocation: "Singapore",
    postedAt: "2026-08-23T00:00:00.000Z",
    now: "2026-08-23T12:00:00.000Z",
    ...overrides,
  };
}

describe("priorityScore", () => {
  it("scores a perfect match at exactly 100 with all component reasons", () => {
    const result = scoreJobSummary(input());
    expect(result.total).toBe(100);
    expect(result.components).toHaveLength(4);
    for (const component of result.components) {
      expect(component.points).toBe(component.maxPoints);
      expect(component.reason.length).toBeGreaterThan(0);
    }
  });

  it("never exceeds the agreed component maxima (50/20/20/10)", () => {
    expect(SCORE_MAX_POINTS).toEqual([
      { key: "titleFit", label: "Title fit", max: 50 },
      { key: "locationFit", label: "Location fit", max: 20 },
      { key: "seniorityFit", label: "Seniority fit", max: 20 },
      { key: "recency", label: "Recency", max: 10 },
    ]);
    const result = scoreJobSummary(input({ title: "Principal Staff Guru" }));
    const sum = result.components.reduce((acc, c) => acc + c.points, 0);
    expect(sum).toBe(result.total);
    expect(result.total).toBeLessThanOrEqual(100);
  });

  it("is deterministic: identical inputs produce identical output", () => {
    const a = scoreJobSummary(input());
    const b = scoreJobSummary(input());
    expect(a).toEqual(b);
  });

  it("penalizes title mismatch proportionally to keyword coverage", () => {
    const full = scoreJobSummary(input()).components.find((c) => c.key === "titleFit")!;
    const partial = scoreJobSummary(
      input({ title: "Account Executive" }),
    ).components.find((c) => c.key === "titleFit")!;
    const none = scoreJobSummary(input({ title: "Barista" })).components.find(
      (c) => c.key === "titleFit",
    )!;
    expect(full.points).toBe(50);
    expect(partial.points).toBeGreaterThan(0);
    expect(partial.points).toBeLessThan(50);
    expect(none.points).toBe(0);
  });

  it("rewards matching location and explains a mismatch", () => {
    const match = scoreJobSummary(input()).components.find((c) => c.key === "locationFit")!;
    const mismatch = scoreJobSummary(
      input({ location: "Berlin, Germany" }),
    ).components.find((c) => c.key === "locationFit")!;
    expect(match.points).toBe(20);
    expect(mismatch.points).toBeLessThan(20);
    expect(mismatch.reason).toMatch(/Berlin/i);
  });

  it("penalizes unsuitable seniority keywords", () => {
    const senior = scoreJobSummary(input()).components.find((c) => c.key === "seniorityFit")!;
    const intern = scoreJobSummary(input({ title: "Intern Account Manager" })).components.find(
      (c) => c.key === "seniorityFit",
    )!;
    expect(senior.points).toBe(20);
    expect(intern.points).toBeLessThan(20);
    expect(intern.reason).toMatch(/intern/i);
  });

  it("decays recency points as the posting ages and handles missing dates", () => {
    const fresh = scoreJobSummary(input()).components.find((c) => c.key === "recency")!;
    const old = scoreJobSummary(
      input({ postedAt: "2026-05-01T00:00:00.000Z" }),
    ).components.find((c) => c.key === "recency")!;
    const missing = scoreJobSummary(input({ postedAt: null })).components.find(
      (c) => c.key === "recency",
    )!;
    expect(fresh.points).toBe(10);
    expect(old.points).toBeGreaterThanOrEqual(0);
    expect(old.points).toBeLessThan(10);
    expect(missing.points).toBeGreaterThanOrEqual(0);
    expect(missing.points).toBeLessThanOrEqual(10);
  });
});
