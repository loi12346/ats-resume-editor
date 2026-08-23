import type { PriorityScoreBreakdown, ScoreComponent, ScoreComponentKey } from "./types";

/** Agreed non-LLM weights: title 50 + location 20 + seniority 20 + recency 10 = 100. */
export const SCORE_MAX_POINTS: Array<{ key: ScoreComponentKey; label: string; max: number }> = [
  { key: "titleFit", label: "Title fit", max: 50 },
  { key: "locationFit", label: "Location fit", max: 20 },
  { key: "seniorityFit", label: "Seniority fit", max: 20 },
  { key: "recency", label: "Recency", max: 10 },
];

export type ScoreInput = {
  title: string;
  searchTargetKeyword: string;
  location: string;
  searchTargetLocation: string;
  postedAt: string | null;
  /** Fixed clock input so scoring stays deterministic and testable. */
  now?: string;
};

const SENIORITY_PENALTIES: Array<{ pattern: RegExp; penalty: number; label: string }> = [
  { pattern: /\bintern(ship)?\b/i, penalty: 20, label: "internship" },
  { pattern: /\bgraduate\b|\bentry[- ]?level\b|\bjunior\b/i, penalty: 10, label: "junior/entry-level" },
];

function tokenize(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

function normalizeLocation(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9,\s]/g, "").trim();
}

function titleFit(title: string, keyword: string): ScoreComponent {
  const spec = SCORE_MAX_POINTS[0];
  const titleTokens = new Set(tokenize(title));
  const keywordTokens = tokenize(keyword);
  if (keywordTokens.length === 0) {
    return { key: spec.key, label: spec.label, points: 0, maxPoints: spec.max, reason: `Search target keyword "${keyword}" could not be tokenized.` };
  }
  const matched = keywordTokens.filter((token) => {
    if (titleTokens.has(token)) return true;
    // Prefix stem: "managers" matches "manager".
    for (const titleToken of titleTokens) {
      if (titleToken.startsWith(token) || token.startsWith(titleToken)) {
        if (Math.min(titleToken.length, token.length) >= 4) return true;
      }
    }
    return false;
  });
  const ratio = matched.length / keywordTokens.length;
  const points = Math.round(spec.max * ratio);
  const reason =
    matched.length === 0
      ? `Title "${title}" shares no keywords with target "${keyword}".`
      : `Title "${title}" matches ${matched.length}/${keywordTokens.length} target keywords (${matched.join(", ")}).`;
  return { key: spec.key, label: spec.label, points, maxPoints: spec.max, reason };
}

function locationFit(location: string, targetLocation: string): ScoreComponent {
  const spec = SCORE_MAX_POINTS[1];
  const jobParts = normalizeLocation(location).split(",").map((p) => p.trim()).filter(Boolean);
  const targetParts = normalizeLocation(targetLocation).split(",").map((p) => p.trim()).filter(Boolean);
  let best = 0;
  let matchedOn = "";
  for (const jobPart of jobParts) {
    for (const targetPart of targetParts) {
      if (jobPart === targetPart) {
        if (best < 1) {
          best = 1;
          matchedOn = jobPart;
        }
      } else if ((jobPart.startsWith(targetPart) || targetPart.startsWith(jobPart)) && Math.min(jobPart.length, targetPart.length) >= 3) {
        if (best < 1) {
          best = Math.max(best, 0.5);
          matchedOn = jobPart;
        }
      }
    }
  }
  const points = Math.round(spec.max * best);
  const reason =
    best === 1
      ? `Location "${location}" matches target region "${targetLocation}" (${matchedOn}).`
      : best > 0
        ? `Location "${location}" partially overlaps target "${targetLocation}".`
        : `Location "${location}" does not match target "${targetLocation}".`;
  return { key: spec.key, label: spec.label, points, maxPoints: spec.max, reason };
}

function seniorityFit(title: string): ScoreComponent {
  const spec = SCORE_MAX_POINTS[2];
  for (const { pattern, penalty, label } of SENIORITY_PENALTIES) {
    if (pattern.test(title)) {
      return {
        key: spec.key,
        label: spec.label,
        points: Math.max(0, spec.max - penalty),
        maxPoints: spec.max,
        reason: `Title contains unsuitable seniority signal "${label}".`,
      };
    }
  }
  return {
    key: spec.key,
    label: spec.label,
    points: spec.max,
    maxPoints: spec.max,
    reason: `No unsuitable seniority signals in title "${title}".`,
  };
}

function recency(postedAt: string | null, nowIso: string): ScoreComponent {
  const spec = SCORE_MAX_POINTS[3];
  if (!postedAt) {
    return {
      key: spec.key,
      label: spec.label,
      points: Math.round(spec.max / 2),
      maxPoints: spec.max,
      reason: "Posting date unknown; awarded half recency credit.",
    };
  }
  const ageDays = Math.max(
    0,
    Math.floor((Date.parse(nowIso) - Date.parse(postedAt)) / (24 * 60 * 60 * 1000)),
  );
  const points = Math.max(0, spec.max - ageDays);
  return {
    key: spec.key,
    label: spec.label,
    points,
    maxPoints: spec.max,
    reason: ageDays === 0 ? "Posted today." : `Posted ${ageDays} day${ageDays === 1 ? "" : "s"} ago.`,
  };
}

/**
 * Deterministic 0–100 Priority Score. Pure function of its inputs — the same
 * job summary always yields the same breakdown.
 */
export function scoreJobSummary(input: ScoreInput): PriorityScoreBreakdown {
  const components = [
    titleFit(input.title, input.searchTargetKeyword),
    locationFit(input.location, input.searchTargetLocation),
    seniorityFit(input.title),
    recency(input.postedAt, input.now ?? new Date().toISOString()),
  ];
  const total = components.reduce((acc, c) => acc + c.points, 0);
  return { total, components };
}
