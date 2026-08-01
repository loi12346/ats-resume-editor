import { normalizeResumeData, parseResumeData } from "./resumeData";
import type { ApplicationBrief, ResumeVersion, WorkspaceBackupV1, WorkspaceStateV1 } from "./types";

export const WORKSPACE_STORAGE_KEY = "ats-resume-editor-workspace-v1";
export const WORKSPACE_RECOVERY_STORAGE_KEY = "ats-resume-editor-workspace-recovery-v1";
export const LEGACY_VERSIONS_STORAGE_KEY = "ats-resume-editor-versions";
export const LEGACY_NEXT_ID_STORAGE_KEY = "ats-resume-editor-next-id";

export type WorkspaceStorage = Pick<Storage, "getItem" | "setItem">;
export type WorkspaceReadStatus = "empty" | "ready" | "migrated" | "partial" | "recovery_required";

export type WorkspaceInvalidEntry = {
  index: number;
  reason: string;
  value: unknown;
};

export type WorkspaceRecovery = {
  sourceKey: string;
  raw: string;
  reason: string;
};

export type WorkspaceReadResult = {
  status: WorkspaceReadStatus;
  state: WorkspaceStateV1 | null;
  recovery: WorkspaceRecovery | null;
  invalidEntries: WorkspaceInvalidEntry[];
  migratedFromLegacy: boolean;
};

export type WorkspaceBackupParseResult =
  | { ok: true; backup: WorkspaceBackupV1 }
  | { ok: false; error: string };

export type RestoreWorkspaceOptions = {
  mode?: "merge" | "replace";
  confirmReplace?: boolean;
};

export function emptyApplicationBrief(): ApplicationBrief {
  return { jobDescription: "", performanceEvidence: "", sourceUrl: "" };
}

export function normalizeApplicationBrief(value: unknown): ApplicationBrief {
  if (!isRecord(value)) return emptyApplicationBrief();
  return {
    jobDescription: asString(value.jobDescription),
    performanceEvidence: asString(value.performanceEvidence),
    sourceUrl: asString(value.sourceUrl),
  };
}

export function normalizeResumeVersion(value: unknown, fallbackNow = timestamp()): ResumeVersion | null {
  if (!isRecord(value)) return null;
  const id = positiveInteger(value.id);
  const data = parseResumeData(value.data);
  if (id === null || !data) return null;

  return {
    id,
    profileId: nonNegativeInteger(value.profileId) ?? 0,
    profileName: asString(value.profileName) || "General",
    targetRole: asString(value.targetRole) || "General",
    applicationCompany: asString(value.applicationCompany),
    applicationBrief: normalizeApplicationBrief(value.applicationBrief),
    name: asString(value.name) || `Resume ${id}`,
    data: normalizeResumeData(data),
    createdAt: asDateString(value.createdAt) || fallbackNow,
    updatedAt: asDateString(value.updatedAt) || fallbackNow,
  };
}

export function createWorkspaceState(
  versions: ResumeVersion[],
  nextId?: number,
  dates: Partial<Pick<WorkspaceStateV1, "createdAt" | "updatedAt">> = {},
): WorkspaceStateV1 {
  const now = timestamp();
  const normalized = versions
    .map((version) => normalizeResumeVersion(version, now))
    .filter((version): version is ResumeVersion => Boolean(version));
  const minimumNextId = normalized.reduce((highest, version) => Math.max(highest, version.id + 1), 1);

  return {
    schemaVersion: 1,
    nextId: Math.max(positiveInteger(nextId) ?? 1, minimumNextId),
    versions: normalized,
    createdAt: asDateString(dates.createdAt) || now,
    updatedAt: asDateString(dates.updatedAt) || now,
  };
}

export function readWorkspace(storage: WorkspaceStorage | null = browserStorage()): WorkspaceReadResult {
  if (!storage) return emptyReadResult();

  const archivedRecovery = readArchivedRecovery(storage);

  let workspaceRaw: string | null;
  try {
    workspaceRaw = storage.getItem(WORKSPACE_STORAGE_KEY);
  } catch (error) {
    return recoveryResult(WORKSPACE_STORAGE_KEY, "", errorMessage(error, "Browser storage is unavailable."));
  }

  if (workspaceRaw !== null) {
    const current = readCurrentWorkspace(workspaceRaw);
    if (current.status !== "recovery_required" && !current.recovery && archivedRecovery) {
      return { ...current, status: "partial", recovery: archivedRecovery };
    }
    return current;
  }

  let legacyRaw: string | null;
  try {
    legacyRaw = storage.getItem(LEGACY_VERSIONS_STORAGE_KEY);
  } catch (error) {
    return recoveryResult(LEGACY_VERSIONS_STORAGE_KEY, "", errorMessage(error, "Legacy storage is unavailable."));
  }
  if (legacyRaw === null) {
    const empty = emptyReadResult();
    return archivedRecovery ? { ...empty, status: "partial", recovery: archivedRecovery } : empty;
  }

  const parsed = parseJson(legacyRaw);
  if (!parsed.ok || !Array.isArray(parsed.value)) {
    return recoveryResult(
      LEGACY_VERSIONS_STORAGE_KEY,
      legacyRaw,
      parsed.ok ? "Legacy workspace is not a version array." : parsed.error,
    );
  }

  const now = timestamp();
  const versions = parseVersionList(parsed.value, now);
  let legacyNextId: number | null = null;
  try {
    legacyNextId = positiveInteger(storage.getItem(LEGACY_NEXT_ID_STORAGE_KEY));
  } catch {
    // The versions are still recoverable when the separate counter is not.
  }
  const state = createWorkspaceState(versions.valid, legacyNextId ?? undefined, {
    createdAt: oldestVersionDate(versions.valid) || now,
    updatedAt: newestVersionDate(versions.valid) || now,
  });
  const partialRecovery = versions.invalid.length
    ? { sourceKey: LEGACY_VERSIONS_STORAGE_KEY, raw: legacyRaw, reason: "Some legacy versions could not be read." }
    : null;

  try {
    storage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(state));
  } catch (error) {
    return {
      status: "partial",
      state,
      recovery: {
        sourceKey: LEGACY_VERSIONS_STORAGE_KEY,
        raw: legacyRaw,
        reason: errorMessage(error, "The migrated workspace could not be saved."),
      },
      invalidEntries: versions.invalid,
      migratedFromLegacy: true,
    };
  }

  return {
    status: versions.invalid.length ? "partial" : "migrated",
    state,
    recovery: partialRecovery ?? archivedRecovery,
    invalidEntries: versions.invalid,
    migratedFromLegacy: true,
  };
}

export function archiveWorkspaceRecovery(
  recovery: WorkspaceRecovery,
  storage: WorkspaceStorage | null = browserStorage(),
) {
  if (!storage) throw new Error("Browser storage is unavailable.");
  storage.setItem(
    WORKSPACE_RECOVERY_STORAGE_KEY,
    JSON.stringify({ ...recovery, archivedAt: timestamp() }),
  );
}

export function writeWorkspace(
  state: WorkspaceStateV1,
  storage: WorkspaceStorage | null = browserStorage(),
): WorkspaceStateV1 {
  if (!storage) throw new Error("Browser storage is unavailable.");
  const persisted = createWorkspaceState(state.versions, state.nextId, {
    createdAt: state.createdAt,
    updatedAt: timestamp(),
  });
  storage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(persisted));
  return persisted;
}

export function createWorkspaceBackup(state: WorkspaceStateV1): WorkspaceBackupV1 {
  const normalized = createWorkspaceState(state.versions, state.nextId, {
    createdAt: state.createdAt,
    updatedAt: state.updatedAt,
  });
  return {
    ...normalized,
    format: "ats-resume-editor-workspace",
    exportedAt: timestamp(),
  };
}

export function serializeWorkspaceBackup(state: WorkspaceStateV1) {
  return JSON.stringify(createWorkspaceBackup(state), null, 2);
}

export function parseWorkspaceBackup(value: unknown): WorkspaceBackupParseResult {
  const decoded = typeof value === "string" ? parseJson(value) : { ok: true as const, value };
  if (!decoded.ok) return { ok: false, error: decoded.error };
  if (!isRecord(decoded.value)) return { ok: false, error: "Backup must be a JSON object." };
  if (decoded.value.format !== "ats-resume-editor-workspace" || decoded.value.schemaVersion !== 1) {
    return { ok: false, error: "Unsupported workspace backup format or schema version." };
  }

  const parsed = parseWorkspaceObject(decoded.value);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  if (parsed.invalidEntries.length > 0) {
    return { ok: false, error: `Backup contains ${parsed.invalidEntries.length} unreadable version(s).` };
  }

  return {
    ok: true,
    backup: {
      ...parsed.state,
      format: "ats-resume-editor-workspace",
      exportedAt: asDateString(decoded.value.exportedAt) || timestamp(),
    },
  };
}

export function restoreWorkspaceBackup(
  current: WorkspaceStateV1,
  backupValue: WorkspaceBackupV1 | unknown,
  options: RestoreWorkspaceOptions = {},
): WorkspaceStateV1 {
  const parsed = parseWorkspaceBackup(backupValue);
  if (!parsed.ok) throw new Error(parsed.error);

  const mode = options.mode ?? "merge";
  if (mode === "replace") {
    if (options.confirmReplace !== true) throw new Error("Replacing the workspace requires explicit confirmation.");
    return createWorkspaceState(parsed.backup.versions, parsed.backup.nextId, {
      createdAt: parsed.backup.createdAt,
      updatedAt: timestamp(),
    });
  }

  let nextId = Math.max(
    current.nextId,
    current.versions.reduce((highest, version) => Math.max(highest, version.id + 1), 1),
  );
  const importedAt = timestamp();
  const importedVersions = parsed.backup.versions.map((version) => ({
    ...version,
    id: nextId++,
    applicationBrief: normalizeApplicationBrief(version.applicationBrief),
    data: normalizeResumeData(version.data),
    createdAt: importedAt,
    updatedAt: importedAt,
  }));

  return createWorkspaceState([...importedVersions, ...current.versions], nextId, {
    createdAt: current.createdAt,
    updatedAt: importedAt,
  });
}

function readCurrentWorkspace(raw: string): WorkspaceReadResult {
  const decoded = parseJson(raw);
  if (!decoded.ok) return recoveryResult(WORKSPACE_STORAGE_KEY, raw, decoded.error);
  const parsed = parseWorkspaceObject(decoded.value);
  if (!parsed.ok) return recoveryResult(WORKSPACE_STORAGE_KEY, raw, parsed.error);

  return {
    status: parsed.invalidEntries.length ? "partial" : "ready",
    state: parsed.state,
    recovery: parsed.invalidEntries.length
      ? { sourceKey: WORKSPACE_STORAGE_KEY, raw, reason: "Some saved versions could not be read." }
      : null,
    invalidEntries: parsed.invalidEntries,
    migratedFromLegacy: false,
  };
}

function readArchivedRecovery(storage: WorkspaceStorage): WorkspaceRecovery | null {
  try {
    const raw = storage.getItem(WORKSPACE_RECOVERY_STORAGE_KEY);
    if (!raw) return null;
    const parsed = parseJson(raw);
    if (!parsed.ok || !isRecord(parsed.value)) return null;
    const sourceKey = asString(parsed.value.sourceKey);
    const originalRaw = asString(parsed.value.raw);
    const reason = asString(parsed.value.reason);
    if (!sourceKey || !reason) return null;
    return { sourceKey, raw: originalRaw, reason };
  } catch {
    return null;
  }
}

function parseWorkspaceObject(value: unknown):
  | { ok: true; state: WorkspaceStateV1; invalidEntries: WorkspaceInvalidEntry[] }
  | { ok: false; error: string } {
  if (!isRecord(value)) return { ok: false, error: "Workspace is not a JSON object." };
  if (value.schemaVersion !== 1) return { ok: false, error: "Unsupported workspace schema version." };
  if (!Array.isArray(value.versions)) return { ok: false, error: "Workspace versions are missing or invalid." };

  const now = timestamp();
  const versions = parseVersionList(value.versions, now);
  return {
    ok: true,
    state: createWorkspaceState(versions.valid, positiveInteger(value.nextId) ?? undefined, {
      createdAt: asDateString(value.createdAt) || now,
      updatedAt: asDateString(value.updatedAt) || now,
    }),
    invalidEntries: versions.invalid,
  };
}

function parseVersionList(values: unknown[], fallbackNow: string) {
  const valid: ResumeVersion[] = [];
  const invalid: WorkspaceInvalidEntry[] = [];
  const ids = new Set<number>();

  values.forEach((value, index) => {
    const version = normalizeResumeVersion(value, fallbackNow);
    if (!version) {
      invalid.push({ index, reason: "Invalid resume version structure.", value });
      return;
    }
    if (ids.has(version.id)) {
      invalid.push({ index, reason: `Duplicate resume version ID ${version.id}.`, value });
      return;
    }
    ids.add(version.id);
    valid.push(version);
  });

  return { valid, invalid };
}

function recoveryResult(sourceKey: string, raw: string, reason: string): WorkspaceReadResult {
  return {
    status: "recovery_required",
    state: null,
    recovery: { sourceKey, raw, reason },
    invalidEntries: [],
    migratedFromLegacy: false,
  };
}

function emptyReadResult(): WorkspaceReadResult {
  return {
    status: "empty",
    state: null,
    recovery: null,
    invalidEntries: [],
    migratedFromLegacy: false,
  };
}

function browserStorage(): WorkspaceStorage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function parseJson(value: string): { ok: true; value: unknown } | { ok: false; error: string } {
  try {
    return { ok: true, value: JSON.parse(value) };
  } catch (error) {
    return { ok: false, error: errorMessage(error, "Stored workspace is not valid JSON.") };
  }
}

function positiveInteger(value: unknown) {
  const number = typeof value === "string" && value.trim() ? Number(value) : value;
  return typeof number === "number" && Number.isInteger(number) && number > 0 ? number : null;
}

function nonNegativeInteger(value: unknown) {
  const number = typeof value === "string" && value.trim() ? Number(value) : value;
  return typeof number === "number" && Number.isInteger(number) && number >= 0 ? number : null;
}

function asString(value: unknown) {
  return typeof value === "string" ? value : "";
}

function asDateString(value: unknown) {
  if (typeof value !== "string" || !value.trim() || Number.isNaN(Date.parse(value))) return "";
  return value;
}

function oldestVersionDate(versions: ResumeVersion[]) {
  return versions.map((version) => version.createdAt).sort()[0] ?? "";
}

function newestVersionDate(versions: ResumeVersion[]) {
  return versions.map((version) => version.updatedAt).sort().at(-1) ?? "";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

function timestamp() {
  return new Date().toISOString();
}
