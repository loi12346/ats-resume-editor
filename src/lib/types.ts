export type ContactInfo = {
  fullName: string;
  headline: string;
  location: string;
  email: string;
  phone: string;
  links: string;
};

export type ResumeItem = {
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
};

export type EducationItem = {
  id: string;
  school: string;
  degree: string;
  location: string;
  start: string;
  end: string;
  details: string;
};

export type ResumeData = {
  contact: ContactInfo;
  summary: string;
  hardSkills: string[];
  softSkills: string[];
  languages: string[];
  skills?: string[];
  experience: ResumeItem[];
  projects: ResumeItem[];
  education: EducationItem[];
};

export type ApplicationBrief = {
  jobDescription: string;
  performanceEvidence: string;
  sourceUrl: string;
};

export type ResumeVersion = {
  id: number;
  profileId: number;
  profileName: string;
  targetRole: string;
  applicationCompany?: string;
  applicationBrief?: ApplicationBrief;
  name: string;
  data: ResumeData;
  createdAt: string;
  updatedAt: string;
};

export type ResumeListItem = Omit<ResumeVersion, "data"> & {
  previewName: string;
};

export type WorkspaceStateV1 = {
  schemaVersion: 1;
  nextId: number;
  versions: ResumeVersion[];
  createdAt: string;
  updatedAt: string;
};

export type WorkspaceBackupV1 = WorkspaceStateV1 & {
  format: "ats-resume-editor-workspace";
  exportedAt: string;
};

export type PdfLayoutDensity = "comfortable" | "tight" | "overflow";

export type PdfLayoutAnalysis = {
  fitsOnePage: boolean;
  pageCount: number;
  fontSize: number;
  density: PdfLayoutDensity;
  usedHeight: number;
  availableHeight: number;
  overflowByPoints: number;
};

export type ResumeSectionKey = "header" | "summary" | "experience" | "projects" | "education" | "skills";

export type ResumeHealthIssue = {
  code:
    | "missing_full_name"
    | "missing_headline"
    | "missing_contact"
    | "empty_bullets"
    | "pdf_overflow";
  severity: "error" | "warning";
  message: string;
  section: ResumeSectionKey;
  count?: number;
};

export type ResumeHealth = {
  fitsOnePage: boolean;
  fontSize: number;
  density: PdfLayoutDensity;
  issues: ResumeHealthIssue[];
  sectionWordCounts: Record<ResumeSectionKey, number>;
  totalWords: number;
  mostVerboseSection: ResumeSectionKey | null;
  pdf: PdfLayoutAnalysis;
};
