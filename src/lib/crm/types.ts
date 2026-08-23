/** CRM domain types for the local Job CRM (SQLite is the sole system of record). */

export type SearchTarget = {
  id: number;
  keyword: string;
  location: string;
  enabled: boolean;
  profileHint: string;
  lastRunAt: string | null;
  createdAt: string;
};

export type JobStage =
  | "New"
  | "Interested"
  | "Ready"
  | "Applied"
  | "Interview"
  | "Rejected"
  | "Offer"
  | "Withdrawn"
  | "Not Interested";

export type ScoreComponentKey = "titleFit" | "locationFit" | "seniorityFit" | "recency";

export type ScoreComponent = {
  key: ScoreComponentKey;
  label: string;
  points: number;
  maxPoints: number;
  reason: string;
};

/** Deterministic, explainable 0-100 score persisted with every Job. */
export type PriorityScoreBreakdown = {
  total: number;
  components: ScoreComponent[];
};

export type Job = {
  id: number;
  /** Primary external identity: the LinkedIn job id when available. */
  linkedInJobId: string | null;
  canonicalUrl: string;
  title: string;
  company: string;
  location: string;
  postedAt: string | null;
  sourceUrl: string;
  searchTargetId: number;
  stage: JobStage;
  scoreTotal: number;
  scoreComponents: ScoreComponent[];
  appliedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

/** Summary metadata returned by a Browser Source adapter during Refill. */
export type JobSummaryInput = {
  linkedInJobId: string | null;
  url: string;
  title: string;
  company: string;
  location: string;
  postedAt: string | null;
};

export type ApplicationResume = {
  id: number;
  jobId: number;
  resumeData: ResumeDataLike;
  generatedBy: string;
  createdAt: string;
};

/**
 * Structural subset of the legacy `ResumeData` type kept CRM-side so the CRM
 * layer does not import legacy UI types. The Headless Resume Engine accepts
 * this shape unchanged.
 */
export type ResumeDataLike = {
  contact: {
    fullName: string;
    headline: string;
    location: string;
    email: string;
    phone: string;
    links: string;
  };
  summary: string;
  hardSkills: string[];
  softSkills: string[];
  languages: string[];
  experience: Array<{
    id: string;
    organization: string;
    role: string;
    location: string;
    start: string;
    end: string;
    keywords: string;
    impact: string;
    originalDescription: string;
    bullets: string[];
  }>;
  projects: ResumeDataLike["experience"];
  education: Array<{
    id: string;
    school: string;
    degree: string;
    location: string;
    start: string;
    end: string;
    details: string;
  }>;
};

export type Artifact = {
  id: number;
  jobId: number;
  kind: "resume-pdf";
  filePath: string;
  fileName: string;
  byteSize: number;
  createdAt: string;
};
