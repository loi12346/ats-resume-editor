import { describe, expect, it } from "vitest";

import { normalizeResumeData, parseResumeData } from "../src/lib/resumeData";
import type { ResumeData, ResumeVersion } from "../src/lib/types";
import {
  LEGACY_NEXT_ID_STORAGE_KEY,
  LEGACY_VERSIONS_STORAGE_KEY,
  WORKSPACE_RECOVERY_STORAGE_KEY,
  WORKSPACE_STORAGE_KEY,
  archiveWorkspaceRecovery,
  createWorkspaceBackup,
  createWorkspaceState,
  parseWorkspaceBackup,
  readWorkspace,
  restoreWorkspaceBackup,
  serializeWorkspaceBackup,
  writeWorkspace,
} from "../src/lib/workspace";

const NOW = "2026-08-01T09:00:00.000Z";

function resumeData(overrides: Partial<ResumeData> = {}): ResumeData {
  return {
    contact: {
      fullName: "Ada Lovelace",
      headline: "Software Engineer",
      location: "London",
      email: "ada@example.com",
      phone: "",
      links: "github.com/ada",
    },
    summary: "Builds reliable analytical software.",
    hardSkills: ["TypeScript"],
    softSkills: ["Communication"],
    languages: ["English"],
    experience: [],
    projects: [],
    education: [],
    ...overrides,
  };
}

function version(id: number, overrides: Partial<ResumeVersion> = {}): ResumeVersion {
  return {
    id,
    profileId: 0,
    profileName: "General",
    targetRole: "Software Engineer",
    applicationCompany: "Analytical Engines",
    applicationBrief: {
      jobDescription: "Build TypeScript services",
      performanceEvidence: "Reduced failures by 30%",
      sourceUrl: "https://example.com/jobs/engineer",
    },
    name: `Resume ${id}`,
    data: resumeData(),
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  const writes: Array<[string, string]> = [];
  return {
    values,
    writes,
    storage: {
      getItem(key: string) {
        return values.get(key) ?? null;
      },
      setItem(key: string, value: string) {
        writes.push([key, value]);
        values.set(key, value);
      },
    },
  };
}

describe("workspace persistence", () => {
  it("migrates the legacy version array into schema v1 without losing metadata", () => {
    const legacy = version(4, { applicationBrief: undefined });
    const store = memoryStorage({
      [LEGACY_VERSIONS_STORAGE_KEY]: JSON.stringify([legacy]),
      [LEGACY_NEXT_ID_STORAGE_KEY]: "9",
    });

    const result = readWorkspace(store.storage);

    expect(result.status).toBe("migrated");
    expect(result.migratedFromLegacy).toBe(true);
    expect(result.state).toMatchObject({ schemaVersion: 1, nextId: 9 });
    expect(result.state?.versions).toHaveLength(1);
    expect(result.state?.versions[0].applicationCompany).toBe("Analytical Engines");
    expect(result.state?.versions[0].applicationBrief).toEqual({
      jobDescription: "",
      performanceEvidence: "",
      sourceUrl: "",
    });

    const migratedRaw = store.values.get(WORKSPACE_STORAGE_KEY);
    expect(migratedRaw).toBeDefined();
    expect(JSON.parse(migratedRaw ?? "{}")).toMatchObject({ schemaVersion: 1, nextId: 9 });
  });

  it("isolates a damaged version while retaining readable versions", () => {
    const raw = JSON.stringify({
      schemaVersion: 1,
      nextId: 8,
      versions: [version(2), { id: 7, name: "Damaged", data: { summary: "missing structure" } }],
      createdAt: NOW,
      updatedAt: NOW,
    });
    const store = memoryStorage({ [WORKSPACE_STORAGE_KEY]: raw });

    const result = readWorkspace(store.storage);

    expect(result.status).toBe("partial");
    expect(result.state?.versions.map((item) => item.id)).toEqual([2]);
    expect(result.invalidEntries).toHaveLength(1);
    expect(result.invalidEntries[0]).toMatchObject({ index: 1, reason: "Invalid resume version structure." });
    expect(result.recovery).toMatchObject({ sourceKey: WORKSPACE_STORAGE_KEY, raw });
    expect(store.writes).toEqual([]);
  });

  it("preserves an entirely corrupted workspace verbatim and never overwrites it", () => {
    const raw = "{not valid json";
    const store = memoryStorage({ [WORKSPACE_STORAGE_KEY]: raw });

    const result = readWorkspace(store.storage);

    expect(result.status).toBe("recovery_required");
    expect(result.state).toBeNull();
    expect(result.recovery).toMatchObject({ sourceKey: WORKSPACE_STORAGE_KEY, raw });
    expect(store.values.get(WORKSPACE_STORAGE_KEY)).toBe(raw);
    expect(store.writes).toEqual([]);
  });

  it("keeps unreadable legacy storage available for recovery instead of seeding over it", () => {
    const raw = "not-json-from-the-old-schema";
    const store = memoryStorage({ [LEGACY_VERSIONS_STORAGE_KEY]: raw });

    const result = readWorkspace(store.storage);

    expect(result.status).toBe("recovery_required");
    expect(result.state).toBeNull();
    expect(result.recovery).toMatchObject({ sourceKey: LEGACY_VERSIONS_STORAGE_KEY, raw });
    expect(store.values.get(LEGACY_VERSIONS_STORAGE_KEY)).toBe(raw);
    expect(store.values.has(WORKSPACE_STORAGE_KEY)).toBe(false);
    expect(store.writes).toEqual([]);
  });

  it("archives an unreadable workspace before a user starts fresh", () => {
    const recovery = { sourceKey: WORKSPACE_STORAGE_KEY, raw: "{broken", reason: "Invalid JSON" };
    const store = memoryStorage();

    archiveWorkspaceRecovery(recovery, store.storage);
    const archived = JSON.parse(store.values.get(WORKSPACE_RECOVERY_STORAGE_KEY) ?? "{}");
    expect(archived).toMatchObject(recovery);

    store.storage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(createWorkspaceState([version(1)], 2)));
    const result = readWorkspace(store.storage);
    expect(result.status).toBe("partial");
    expect(result.state?.versions).toHaveLength(1);
    expect(result.recovery).toEqual(recovery);
  });

  it("round-trips a workspace backup and remaps every merged ID away from conflicts", () => {
    const current = createWorkspaceState([version(1)], 2, { createdAt: NOW, updatedAt: NOW });
    const source = createWorkspaceState(
      [
        version(1, { name: "Conflicting import" }),
        version(8, { name: "Second import", applicationCompany: "New Company" }),
      ],
      9,
      { createdAt: NOW, updatedAt: NOW },
    );

    const parsed = parseWorkspaceBackup(serializeWorkspaceBackup(source));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.backup.versions[0].applicationBrief).toEqual(source.versions[0].applicationBrief);

    const merged = restoreWorkspaceBackup(current, parsed.backup);
    expect(merged.versions.map((item) => item.id)).toEqual([2, 3, 1]);
    expect(new Set(merged.versions.map((item) => item.id)).size).toBe(3);
    expect(merged.nextId).toBe(4);
    expect(merged.versions[0]).toMatchObject({ name: "Conflicting import", applicationCompany: "Analytical Engines" });
    expect(merged.versions[1]).toMatchObject({ name: "Second import", applicationCompany: "New Company" });
  });

  it("requires explicit confirmation for replacement and restores the backup state when confirmed", () => {
    const current = createWorkspaceState([version(1)], 2, { createdAt: NOW, updatedAt: NOW });
    const source = createWorkspaceState([version(7)], 12, { createdAt: NOW, updatedAt: NOW });
    const backup = createWorkspaceBackup(source);

    expect(() => restoreWorkspaceBackup(current, backup, { mode: "replace" })).toThrow(/explicit confirmation/i);

    const replaced = restoreWorkspaceBackup(current, backup, { mode: "replace", confirmReplace: true });
    expect(replaced.schemaVersion).toBe(1);
    expect(replaced.nextId).toBe(12);
    expect(replaced.versions).toHaveLength(1);
    expect(replaced.versions[0]).toMatchObject({ id: 7, name: "Resume 7" });
    expect(replaced.versions[0].applicationBrief).toEqual(source.versions[0].applicationBrief);
  });

  it("surfaces quota failures without replacing the previously stored workspace", () => {
    const previous = JSON.stringify(createWorkspaceState([version(1)], 2));
    const store = memoryStorage({ [WORKSPACE_STORAGE_KEY]: previous });
    const quotaStorage = {
      getItem: store.storage.getItem,
      setItem() {
        throw new DOMException("Storage quota exceeded", "QuotaExceededError");
      },
    };

    expect(() => writeWorkspace(createWorkspaceState([version(2)], 3), quotaStorage)).toThrow(/quota/i);
    expect(store.values.get(WORKSPACE_STORAGE_KEY)).toBe(previous);
  });
});

describe("resume data migration", () => {
  it("honors an explicitly cleared modern skills list instead of reviving legacy skills", () => {
    const legacyAndModern = resumeData({ hardSkills: [], skills: ["Legacy Skill"] });

    expect(normalizeResumeData(legacyAndModern).hardSkills).toEqual([]);
    expect(parseResumeData(legacyAndModern)?.hardSkills).toEqual([]);
  });
});
