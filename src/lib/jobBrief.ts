import type { ResumeData } from "./types";

const DEFAULT_KEYWORD_LIMIT = 20;
const MAX_KEYWORD_LIMIT = 20;

export type JobKeywordCoverage = {
  matched: string[];
  missing: string[];
};

type KeywordCandidate = {
  canonical: string;
  display: string;
  count: number;
  firstIndex: number;
  score: number;
  phrase: boolean;
};

const STOP_WORDS = new Set(
  [
    "a",
    "about",
    "above",
    "after",
    "again",
    "against",
    "all",
    "also",
    "am",
    "an",
    "analyze",
    "analyzing",
    "and",
    "any",
    "are",
    "as",
    "at",
    "be",
    "because",
    "been",
    "before",
    "being",
    "below",
    "between",
    "both",
    "build",
    "building",
    "but",
    "by",
    "can",
    "candidate",
    "candidates",
    "company",
    "collaborate",
    "collaborating",
    "conduct",
    "conducting",
    "could",
    "create",
    "creating",
    "day",
    "days",
    "deliver",
    "delivering",
    "develop",
    "developing",
    "do",
    "does",
    "doing",
    "drive",
    "driving",
    "ensure",
    "ensuring",
    "each",
    "employer",
    "equal",
    "etc",
    "excellent",
    "few",
    "for",
    "from",
    "further",
    "had",
    "has",
    "have",
    "having",
    "he",
    "her",
    "here",
    "hers",
    "herself",
    "him",
    "himself",
    "his",
    "how",
    "i",
    "if",
    "in",
    "including",
    "implement",
    "implementing",
    "into",
    "is",
    "it",
    "its",
    "itself",
    "job",
    "join",
    "just",
    "looking",
    "manage",
    "managing",
    "maintain",
    "maintaining",
    "may",
    "me",
    "more",
    "most",
    "must",
    "my",
    "myself",
    "need",
    "needs",
    "no",
    "nor",
    "not",
    "now",
    "of",
    "off",
    "on",
    "once",
    "only",
    "or",
    "other",
    "our",
    "ours",
    "ourselves",
    "out",
    "over",
    "own",
    "oversee",
    "overseeing",
    "per",
    "position",
    "partner",
    "partnering",
    "preferred",
    "provide",
    "providing",
    "qualification",
    "qualifications",
    "requirement",
    "requirements",
    "required",
    "require",
    "responsible",
    "responsibilities",
    "responsibility",
    "role",
    "same",
    "seeking",
    "support",
    "supporting",
    "she",
    "should",
    "so",
    "some",
    "such",
    "strong",
    "than",
    "that",
    "the",
    "their",
    "theirs",
    "them",
    "themselves",
    "then",
    "there",
    "these",
    "they",
    "this",
    "those",
    "through",
    "to",
    "too",
    "under",
    "until",
    "up",
    "use",
    "using",
    "very",
    "was",
    "we",
    "were",
    "what",
    "when",
    "where",
    "which",
    "while",
    "who",
    "whom",
    "why",
    "will",
    "with",
    "within",
    "work",
    "working",
    "would",
    "proven",
    "demonstrated",
    "year",
    "years",
    "you",
    "your",
    "yours",
    "yourself",
    "yourselves",
  ].map((word) => normalizeKeywordText(word)),
);

const GENERIC_SINGLE_WORDS = new Set([
  "ability",
  "experience",
  "knowledge",
  "management",
  "skill",
  "skills",
]);

const PHRASES = [
  "account executive",
  "account management",
  "agile methodologies",
  "artificial intelligence",
  "business analysis",
  "business development",
  "business intelligence",
  "change management",
  "cloud computing",
  "communication skills",
  "continuous delivery",
  "continuous integration",
  "cross-functional collaboration",
  "cross-functional teams",
  "customer experience",
  "customer relationship management",
  "customer success",
  "customer success manager",
  "data analysis",
  "data analytics",
  "data engineering",
  "data visualization",
  "digital marketing",
  "financial analysis",
  "full stack",
  "go-to-market",
  "key account management",
  "machine learning",
  "natural language processing",
  "people management",
  "problem solving",
  "process improvement",
  "product management",
  "product manager",
  "product operations",
  "program management",
  "project management",
  "project manager",
  "quality assurance",
  "requirements gathering",
  "revenue operations",
  "risk management",
  "sales operations",
  "search engine optimization",
  "software development",
  "software engineer",
  "stakeholder management",
  "strategic planning",
  "supply chain",
  "technical support",
  "user experience",
  "user research",
  "verbal communication",
  "workflow automation",
  "written communication",
] as const;

const KNOWN_SINGLE_KEYWORDS = new Set([
  "agile",
  "analytics",
  "angular",
  "api",
  "aspnet",
  "automation",
  "aws",
  "azure",
  "b2b",
  "b2c",
  "budgeting",
  "cicd",
  "communication",
  "compliance",
  "confluence",
  "cplusplus",
  "crm",
  "csharp",
  "data",
  "docker",
  "dotnet",
  "excel",
  "experimentation",
  "figma",
  "forecasting",
  "fsharp",
  "gcp",
  "git",
  "github",
  "gitlab",
  "golang",
  "graphql",
  "hubspot",
  "java",
  "javascript",
  "jira",
  "kanban",
  "kotlin",
  "kubernetes",
  "leadership",
  "mongodb",
  "mysql",
  "negotiation",
  "nextjs",
  "nodejs",
  "nosql",
  "onboarding",
  "optimization",
  "postgresql",
  "powerbi",
  "python",
  "react",
  "redis",
  "renewals",
  "research",
  "rest",
  "retention",
  "salesforce",
  "sap",
  "saas",
  "scrum",
  "security",
  "seo",
  "sql",
  "strategy",
  "swift",
  "tableau",
  "terraform",
  "typescript",
  "ui",
  "uiux",
  "ux",
  "vue",
]);

const PREFERRED_DISPLAY: Record<string, string> = {
  api: "API",
  aspnet: "ASP.NET",
  aws: "AWS",
  azure: "Azure",
  b2b: "B2B",
  b2c: "B2C",
  cicd: "CI/CD",
  cplusplus: "C++",
  crm: "CRM",
  csharp: "C#",
  dotnet: ".NET",
  fsharp: "F#",
  gcp: "GCP",
  github: "GitHub",
  gitlab: "GitLab",
  graphql: "GraphQL",
  javascript: "JavaScript",
  mongodb: "MongoDB",
  mysql: "MySQL",
  nextjs: "Next.js",
  nodejs: "Node.js",
  nosql: "NoSQL",
  postgresql: "PostgreSQL",
  powerbi: "Power BI",
  rest: "REST",
  saas: "SaaS",
  seo: "SEO",
  sql: "SQL",
  typescript: "TypeScript",
  ui: "UI",
  uiux: "UI/UX",
  ux: "UX",
};

/**
 * Extracts a small, deterministic set of meaningful English JD terms.
 * The returned list is ordered by relevance and never exceeds 20 items.
 */
export function extractJobKeywords(jobDescription: string, limit = DEFAULT_KEYWORD_LIMIT): string[] {
  const requestedLimit = normalizeLimit(limit);
  const normalized = normalizeKeywordText(jobDescription);
  if (!normalized || requestedLimit === 0) return [];

  const wordCounts = countWords(normalized);
  const firstDisplays = collectFirstDisplays(jobDescription);
  const phraseCandidates = collectPhraseCandidates(normalized);
  const phraseCoverage = countPhraseWordCoverage(phraseCandidates);
  const candidates: KeywordCandidate[] = [...phraseCandidates];

  for (const [canonical, occurrence] of wordCounts) {
    if (!isUsefulWord(canonical)) continue;

    const firstDisplay = firstDisplays.get(canonical);
    const known = KNOWN_SINGLE_KEYWORDS.has(canonical);
    const acronym = Boolean(firstDisplay && isAcronym(firstDisplay));
    const coveredByPhrases = phraseCoverage.get(canonical) ?? 0;

    // Avoid returning both halves of a phrase unless the word is also used
    // independently elsewhere in the JD.
    if (coveredByPhrases >= occurrence.count) continue;

    const score =
      occurrence.count * 10 +
      (known ? 55 : 0) +
      (acronym ? 38 : 0) +
      Math.min(canonical.length, 12) / 4;

    candidates.push({
      canonical,
      display: displayKeyword(canonical, firstDisplay),
      count: occurrence.count,
      firstIndex: occurrence.firstIndex,
      score,
      phrase: false,
    });
  }

  return candidates
    .sort(compareCandidates)
    .slice(0, requestedLimit)
    .map((candidate) => candidate.display);
}

/**
 * Builds the exact text used for keyword coverage. It mirrors content that can
 * appear in the resume preview/export and intentionally excludes editor-only
 * fields such as originalDescription and keywords.
 */
export function collectResumeVisibleText(data: ResumeData): string {
  const values: string[] = [
    data.contact.fullName,
    data.contact.headline,
    data.contact.location,
    data.contact.email,
    data.contact.phone,
    data.contact.links,
    data.summary,
    ...data.hardSkills,
    ...data.softSkills,
    ...data.languages,
    ...(data.skills ?? []),
  ];

  for (const item of [...data.experience, ...data.projects]) {
    values.push(
      item.organization,
      item.role,
      item.location,
      item.start,
      item.end,
      item.impact,
      ...item.bullets,
    );
  }

  for (const item of data.education) {
    values.push(item.school, item.degree, item.location, item.start, item.end, item.details);
  }

  return values.filter((value) => typeof value === "string" && value.trim()).join("\n");
}

/**
 * Compares JD keywords with resume-visible text using case- and
 * punctuation-insensitive exact term matching. It intentionally returns no
 * score because this is a writing aid, not an ATS simulation.
 */
export function analyzeJobKeywordCoverage(
  jobDescription: string,
  data: ResumeData,
  limit = DEFAULT_KEYWORD_LIMIT,
): JobKeywordCoverage {
  const keywords = extractJobKeywords(jobDescription, limit);
  const resumeText = ` ${normalizeKeywordText(collectResumeVisibleText(data))} `;
  const matched: string[] = [];
  const missing: string[] = [];

  for (const keyword of keywords) {
    const canonical = normalizeKeywordText(keyword);
    if (canonical && resumeText.includes(` ${canonical} `)) matched.push(keyword);
    else missing.push(keyword);
  }

  return { matched, missing };
}

/** Case- and punctuation-normalization shared by extraction and coverage. */
export function normalizeKeywordText(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/(?<![\p{L}\p{N}])asp\s*\.\s*net(?![\p{L}\p{N}])/gu, " aspnet ")
    .replace(/(?<![\p{L}\p{N}])c\s*\+\+(?![\p{L}\p{N}])/gu, " cplusplus ")
    .replace(/(?<![\p{L}\p{N}])c\s*#(?![\p{L}\p{N}])/gu, " csharp ")
    .replace(/(?<![\p{L}\p{N}])f\s*#(?![\p{L}\p{N}])/gu, " fsharp ")
    .replace(/(?<![\p{L}\p{N}])\.\s*net(?![\p{L}\p{N}])/gu, " dotnet ")
    .replace(/\bdot\s*net\b/gu, " dotnet ")
    .replace(/\bci\s*[\/-]?\s*cd\b/gu, " cicd ")
    .replace(/\bui\s*[\/-]?\s*ux\b/gu, " uiux ")
    .replace(/\bpower\s*bi\b/gu, " powerbi ")
    .replace(/\b(node|next|react|vue|express|nest|nuxt)\s*\.?\s*js\b/gu, "$1js")
    .replace(/\bapis\b/gu, "api")
    .replace(/[’']/g, "")
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function normalizeLimit(limit: number) {
  if (!Number.isFinite(limit)) return DEFAULT_KEYWORD_LIMIT;
  return Math.min(MAX_KEYWORD_LIMIT, Math.max(0, Math.floor(limit)));
}

function countWords(normalized: string) {
  const counts = new Map<string, { count: number; firstIndex: number }>();
  normalized.split(" ").forEach((word, index) => {
    if (!word) return;
    const existing = counts.get(word);
    if (existing) existing.count += 1;
    else counts.set(word, { count: 1, firstIndex: index });
  });
  return counts;
}

function collectFirstDisplays(source: string) {
  const displays = new Map<string, string>();
  const tokenPattern = /(?<![\p{L}\p{N}])(?:asp\.net|\.net|c\+\+|c#|f#|[a-z][a-z0-9]*(?:[./+-][a-z0-9+#-]+)*)(?![\p{L}\p{N}])/giu;

  for (const match of source.matchAll(tokenPattern)) {
    const canonical = normalizeKeywordText(match[0]);
    if (canonical && !canonical.includes(" ") && !displays.has(canonical)) {
      displays.set(canonical, match[0]);
    }
  }
  return displays;
}

function collectPhraseCandidates(normalized: string): KeywordCandidate[] {
  const candidates: KeywordCandidate[] = [];

  for (const sourcePhrase of PHRASES) {
    const canonical = normalizeKeywordText(sourcePhrase);
    const occurrence = countExactTerm(normalized, canonical);
    if (occurrence.count === 0) continue;

    const wordCount = canonical.split(" ").length;
    candidates.push({
      canonical,
      display: displayPhrase(sourcePhrase),
      count: occurrence.count,
      firstIndex: occurrence.firstIndex,
      score: 80 + occurrence.count * 12 + wordCount * 4,
      phrase: true,
    });
  }

  return candidates.filter(
    (candidate) =>
      !candidates.some(
        (other) =>
          other !== candidate &&
          other.count >= candidate.count &&
          (` ${other.canonical} `).includes(` ${candidate.canonical} `),
      ),
  );
}

function countExactTerm(text: string, term: string) {
  const haystack = ` ${text} `;
  const needle = ` ${term} `;
  let count = 0;
  let firstIndex = Number.MAX_SAFE_INTEGER;
  let fromIndex = 0;

  while (fromIndex < haystack.length) {
    const foundAt = haystack.indexOf(needle, fromIndex);
    if (foundAt === -1) break;
    if (count === 0) firstIndex = haystack.slice(0, foundAt).split(" ").length - 1;
    count += 1;
    fromIndex = foundAt + needle.length - 1;
  }

  return { count, firstIndex };
}

function countPhraseWordCoverage(candidates: KeywordCandidate[]) {
  const coverage = new Map<string, number>();
  for (const candidate of candidates) {
    for (const word of candidate.canonical.split(" ")) {
      coverage.set(word, (coverage.get(word) ?? 0) + candidate.count);
    }
  }
  return coverage;
}

function isUsefulWord(word: string) {
  if (STOP_WORDS.has(word) || GENERIC_SINGLE_WORDS.has(word)) return false;
  if (/^\d+$/.test(word)) return false;
  if (KNOWN_SINGLE_KEYWORDS.has(word)) return true;
  return word.length >= 3;
}

function displayKeyword(canonical: string, source?: string) {
  if (PREFERRED_DISPLAY[canonical]) return PREFERRED_DISPLAY[canonical];
  return source?.trim() || canonical;
}

function displayPhrase(source: string) {
  const canonical = normalizeKeywordText(source);
  if (PREFERRED_DISPLAY[canonical]) return PREFERRED_DISPLAY[canonical];
  return source.charAt(0).toUpperCase() + source.slice(1);
}

function isAcronym(value: string) {
  const letters = value.replace(/[^A-Za-z]/g, "");
  return letters.length >= 2 && letters.length <= 8 && letters === letters.toUpperCase();
}

function compareCandidates(left: KeywordCandidate, right: KeywordCandidate) {
  if (right.score !== left.score) return right.score - left.score;
  if (right.count !== left.count) return right.count - left.count;
  if (left.firstIndex !== right.firstIndex) return left.firstIndex - right.firstIndex;
  if (left.phrase !== right.phrase) return left.phrase ? -1 : 1;
  return left.display.localeCompare(right.display);
}
