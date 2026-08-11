"use client";

import { ChangeEvent, useEffect, useMemo, useRef, useState } from "react";

import { cloneStarterResume } from "@/lib/defaultResume";
import { buildDocx } from "@/lib/docx";
import { analyzeJobKeywordCoverage } from "@/lib/jobBrief";
import {
  buildPdf,
  buildResumeLayout,
  PDF_MIN_FONT_SIZE,
  PDF_PAGE_HEIGHT,
  PDF_PAGE_WIDTH,
} from "@/lib/pdf";
import { normalizeResumeData } from "@/lib/resumeData";
import { analyzeResumeHealth } from "@/lib/resumeHealth";
import type {
  ApplicationBrief,
  EducationItem,
  ResumeData,
  ResumeHealth,
  ResumeItem,
  ResumeListItem,
  ResumeVersion,
  WorkspaceStateV1,
} from "@/lib/types";
import {
  archiveWorkspaceRecovery,
  createWorkspaceState,
  emptyApplicationBrief,
  normalizeApplicationBrief,
  parseWorkspaceBackup,
  readWorkspace,
  restoreWorkspaceBackup,
  serializeWorkspaceBackup,
  type WorkspaceRecovery,
  writeWorkspace,
} from "@/lib/workspace";
const RESUME_SECTION_LINKS = [
  { id: "section-header", label: "Header" },
  { id: "section-summary", label: "Summary" },
  { id: "section-experience", label: "Experience" },
  { id: "section-projects", label: "Projects" },
  { id: "section-education", label: "Education" },
  { id: "section-skills", label: "Skills" },
];

const blankExperience = (): ResumeItem => ({
  id: makeId("item"),
  organization: "",
  role: "",
  location: "",
  start: "",
  end: "",
  keywords: "",
  impact: "",
  originalDescription: "",
  bullets: ["", "", ""],
});

const blankEducation = (): EducationItem => ({
  id: makeId("edu"),
  school: "",
  degree: "",
  location: "",
  start: "",
  end: "",
  details: "",
});

function makeId(prefix: string) {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return `${prefix}-${crypto.randomUUID()}`;
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  URL.revokeObjectURL(url);
}

function safeName(value: string) {
  return value.replace(/[^a-z0-9-_]+/gi, "_").replace(/^_+|_+$/g, "") || "resume";
}

function trapFocus(event: KeyboardEvent, container: HTMLElement) {
  const focusable = Array.from(
    container.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((element) => !element.hidden && element.getAttribute("aria-hidden") !== "true");
  if (focusable.length === 0) {
    event.preventDefault();
    container.focus();
    return;
  }
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

function versionSignature(version: {
  profileName: string;
  targetRole: string;
  applicationCompany?: string;
  applicationBrief?: ApplicationBrief;
  name: string;
  data: ResumeData;
}) {
  return JSON.stringify({
    profileName: version.profileName,
    targetRole: version.targetRole,
    applicationCompany: version.applicationCompany ?? "",
    applicationBrief: version.applicationBrief ?? { jobDescription: "", performanceEvidence: "", sourceUrl: "" },
    name: version.name,
    data: normalizeResumeData(version.data),
  });
}

function contactInputProps(field: keyof ResumeData["contact"]) {
  if (field === "email") return { type: "email", autoComplete: "email", name: "contact-email" };
  if (field === "phone") return { type: "tel", inputMode: "tel" as const, autoComplete: "tel", name: "contact-phone" };
  if (field === "links") return { type: "url", autoComplete: "url", name: "contact-links" };
  if (field === "fullName") return { type: "text", autoComplete: "name", name: "contact-full-name" };
  if (field === "location") return { type: "text", autoComplete: "address-level2", name: "contact-location" };
  return { type: "text", autoComplete: "off", name: "contact-headline" };
}

export function ResumeEditor() {
  const [storedVersions, setStoredVersions] = useState<ResumeVersion[]>([]);
  const [workspaceState, setWorkspaceState] = useState<WorkspaceStateV1 | null>(null);
  const [workspaceRecovery, setWorkspaceRecovery] = useState<WorkspaceRecovery | null>(null);
  const [invalidVersionCount, setInvalidVersionCount] = useState(0);
  const [versions, setVersions] = useState<ResumeListItem[]>([]);
  const [current, setCurrent] = useState<ResumeVersion | null>(null);
  const [profileName, setProfileName] = useState("General");
  const [targetRole, setTargetRole] = useState("General");
  const [applicationCompany, setApplicationCompany] = useState("");
  const [applicationBrief, setApplicationBrief] = useState<ApplicationBrief>(() => emptyApplicationBrief());
  const [versionName, setVersionName] = useState("Untitled Resume");
  const [data, setData] = useState<ResumeData | null>(null);
  const [status, setStatus] = useState("Loading");
  const [saveState, setSaveState] = useState<"loading" | "editing" | "saving" | "saved" | "error">("loading");
  const [activeTab, setActiveTab] = useState<"content" | "notes" | "aiPrompt">("content");
  const [aiVersionId, setAiVersionId] = useState<number | null>(null);
  const [isWorking, setIsWorking] = useState(false);
  const [isRailHidden, setIsRailHidden] = useState(false);
  const [isPreviewExpanded, setIsPreviewExpanded] = useState(false);
  const [isImportPanelOpen, setIsImportPanelOpen] = useState(false);
  const [activeMenu, setActiveMenu] = useState<"export" | "more" | null>(null);
  const [isMobileRailOpen, setIsMobileRailOpen] = useState(false);
  const [previewZoom, setPreviewZoom] = useState<"fit" | "100" | "125">("fit");
  const [importMode, setImportMode] = useState<"file" | "raw">("file");
  const [rawImportText, setRawImportText] = useState("");
  const [pendingImport, setPendingImport] = useState<ImportedResume | null>(null);
  const [pendingImportName, setPendingImportName] = useState("");
  const importRef = useRef<HTMLInputElement>(null);
  const workspaceImportRef = useRef<HTMLInputElement>(null);
  const workspaceRef = useRef<WorkspaceStateV1 | null>(null);
  const restoreModeRef = useRef<"merge" | "replace">("merge");
  const previewCloseRef = useRef<HTMLButtonElement>(null);
  const previewReturnRef = useRef<HTMLButtonElement | null>(null);
  const importOpenRef = useRef<HTMLButtonElement>(null);
  const previewDialogRef = useRef<HTMLElement>(null);
  const importDialogRef = useRef<HTMLElement>(null);
  const actionLockRef = useRef(false);
  const lastAddAtRef = useRef(0);

  const canDownload = Boolean(data);
  const savedSignature = useMemo(() => (current ? versionSignature(current) : ""), [current]);
  const draftSignature = useMemo(
    () =>
      data
        ? versionSignature({
            profileName,
            targetRole,
            applicationCompany,
            applicationBrief,
            name: versionName,
            data,
          })
        : "",
    [applicationBrief, applicationCompany, data, profileName, targetRole, versionName],
  );
  const hasUnsavedChanges = Boolean(data && (!current || draftSignature !== savedSignature));
  const statusLabel =
    saveState === "editing"
      ? "Editing"
      : saveState === "saving"
        ? "Saving"
        : saveState === "error"
          ? "Save failed"
          : saveState === "saved"
            ? "Saved locally"
            : status;

  useEffect(() => {
    void loadVersions();
  }, []);

  useEffect(() => {
    if (!current || !data || !hasUnsavedChanges || isWorking) return undefined;
    setSaveState("editing");
    const timer = window.setTimeout(() => {
      saveVersion({ quiet: true });
    }, 900);
    return () => window.clearTimeout(timer);
  }, [current?.id, draftSignature, hasUnsavedChanges, isWorking]);

  useEffect(() => {
    if (!hasUnsavedChanges) return undefined;

    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [hasUnsavedChanges]);

  useEffect(() => {
    if (!isPreviewExpanded) return undefined;

    document.body.style.overflow = "hidden";
    window.requestAnimationFrame(() => previewCloseRef.current?.focus());
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsPreviewExpanded(false);
      if (event.key === "Tab" && previewDialogRef.current) trapFocus(event, previewDialogRef.current);
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", handleKeyDown);
      previewReturnRef.current?.focus();
    };
  }, [isPreviewExpanded]);

  useEffect(() => {
    if (!isImportPanelOpen) return undefined;

    document.body.style.overflow = "hidden";
    window.requestAnimationFrame(() => importDialogRef.current?.querySelector<HTMLElement>("button, input, textarea")?.focus());
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsImportPanelOpen(false);
      if (event.key === "Tab" && importDialogRef.current) trapFocus(event, importDialogRef.current);
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", handleKeyDown);
      importOpenRef.current?.focus();
    };
  }, [isImportPanelOpen]);

  useEffect(() => {
    if (!activeMenu) return undefined;
    const handlePointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || !event.target.closest(".command-menu")) setActiveMenu(null);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setActiveMenu(null);
    };
    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [activeMenu]);

  function openPreview(event: React.MouseEvent<HTMLButtonElement>) {
    previewReturnRef.current = event.currentTarget;
    setIsPreviewExpanded(true);
  }

  function applyWorkspaceState(state: WorkspaceStateV1) {
    workspaceRef.current = state;
    setWorkspaceState(state);
    setStoredVersions(state.versions);
    setVersions(toListItems(state.versions));
  }

  async function loadVersions(selectId?: number) {
    try {
      const result = readWorkspace();
      setWorkspaceRecovery(result.recovery);
      setInvalidVersionCount(result.invalidEntries.length);

      if (result.status === "recovery_required") {
        setStatus("Recovery required");
        setSaveState("error");
        return;
      }

      let state = result.state;
      let storageFailed = false;
      if (!state || state.versions.length === 0) {
        const seeded = createWorkspaceState(makeSeedVersions(), 5);
        try {
          state = writeWorkspace(seeded);
        } catch {
          state = seeded;
          storageFailed = true;
        }
      }
      applyWorkspaceState(state);
      const id = selectId ?? state.versions[0]?.id;
      if (id) loadVersion(id, state.versions);
      if (storageFailed) {
        setStatus("Local storage is unavailable");
        setSaveState("error");
      }
    } catch (error) {
      setStatus(error instanceof Error ? `Startup failed: ${error.message}` : "Startup failed");
      setSaveState("error");
    }
  }

  function loadVersion(id: number, sourceVersions = workspaceRef.current?.versions ?? storedVersions) {
    setStatus("Loading version");
    setStoredVersions(sourceVersions);
    const version = sourceVersions.find((item) => item.id === id);
    if (!version) {
      setStatus("Version not found");
      return;
    }
    setCurrent(version);
    setProfileName(version.profileName);
    setTargetRole(version.targetRole);
    setApplicationCompany(version.applicationCompany ?? "");
    setApplicationBrief(version.applicationBrief ?? emptyApplicationBrief());
    setVersionName(version.name);
    setData(normalizeResumeData(version.data));
    setAiVersionId(version.id);
    setStatus("Ready");
    setSaveState("saved");
  }

  function switchVersion(id: number) {
    if (current?.id === id) return;
    if (hasUnsavedChanges && !saveVersion({ quiet: true })) return;
    loadVersion(id, workspaceRef.current?.versions ?? storedVersions);
    setIsMobileRailOpen(false);
  }

  function createBlank(
    profile: string,
    role: string,
    name: string,
    sourceData?: ResumeData,
    company = "",
    brief: ApplicationBrief = emptyApplicationBrief(),
  ) {
    if (actionLockRef.current) return;
    if (hasUnsavedChanges && !saveVersion({ quiet: true })) return;
    actionLockRef.current = true;
    setIsWorking(true);
    try {
      const base = workspaceRef.current ?? createWorkspaceState([]);
      const now = timestamp();
      const version: ResumeVersion = {
        id: base.nextId,
        profileId: 0,
        profileName: profile,
        targetRole: role,
        applicationCompany: company,
        applicationBrief: brief,
        name,
        data: normalizeResumeData(sourceData ?? cloneStarterResume(role)),
        createdAt: now,
        updatedAt: now,
      };
      const persisted = writeWorkspace({ ...base, nextId: base.nextId + 1, versions: [version, ...base.versions] });
      applyWorkspaceState(persisted);
      loadVersion(version.id, persisted.versions);
      setStatus("Created");
    } catch {
      setStatus("Create failed");
    } finally {
      actionLockRef.current = false;
      setIsWorking(false);
    }
  }

  async function addVersion() {
    const now = Date.now();
    if (now - lastAddAtRef.current < 4000) return;
    lastAddAtRef.current = now;

    const stamp = new Date().toLocaleString("en-US", {
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
    const nextName = `Resume Version ${stamp}`;
    createBlank(
      profileName || "General",
      targetRole || "General",
      nextName,
      data ?? undefined,
      applicationCompany,
      applicationBrief,
    );
  }

  function saveVersion(options: { quiet?: boolean } = {}) {
    if (!data || actionLockRef.current) return null;
    actionLockRef.current = true;
    if (!options.quiet) setIsWorking(true);
    try {
      setStatus("Saving");
      setSaveState("saving");
      const base = workspaceRef.current ?? createWorkspaceState([]);
      const now = timestamp();
      const version: ResumeVersion = {
        id: current?.id ?? base.nextId,
        profileId: current?.profileId ?? 0,
        profileName,
        targetRole,
        applicationCompany,
        applicationBrief,
        name: versionName,
        data: normalizeResumeData(data),
        createdAt: current?.createdAt ?? now,
        updatedAt: now,
      };
      const exists = base.versions.some((item) => item.id === version.id);
      const nextVersions = exists
        ? base.versions.map((item) => (item.id === version.id ? version : item))
        : [version, ...base.versions];
      const persisted = writeWorkspace({
        ...base,
        nextId: exists ? base.nextId : Math.max(base.nextId, version.id + 1),
        versions: nextVersions,
      });
      setCurrent(version);
      applyWorkspaceState(persisted);
      setStatus("Saved");
      setSaveState("saved");
      return version;
    } catch {
      setStatus("Save failed");
      setSaveState("error");
      return null;
    } finally {
      actionLockRef.current = false;
      if (!options.quiet) setIsWorking(false);
    }
  }

  function deleteCurrent() {
    if (!current || actionLockRef.current) return;
    deleteVersion(current.id, current.name);
  }

  function deleteVersion(id: number, name: string) {
    if (actionLockRef.current) return;
    if (hasUnsavedChanges && !saveVersion({ quiet: true })) return;
    const base = workspaceRef.current;
    const versions = base?.versions ?? [];
    if (versions.length <= 1) {
      setStatus("Keep at least one version");
      return;
    }
    const confirmed = window.confirm(`Delete "${name}"?`);
    if (!confirmed) return;
    actionLockRef.current = true;
    setIsWorking(true);
    try {
      setStatus("Deleting");
      const nextVersions = versions.filter((version) => version.id !== id);
      const persisted = writeWorkspace({ ...(base ?? createWorkspaceState(nextVersions)), versions: nextVersions });
      applyWorkspaceState(persisted);
      if (current?.id === id) {
        loadVersion(nextVersions[0].id, persisted.versions);
      }
      setStatus("Deleted");
    } catch {
      setStatus("Delete failed");
    } finally {
      actionLockRef.current = false;
      setIsWorking(false);
    }
  }

  async function downloadDocx() {
    if (!data) return;
    saveVersion();
    const docx = buildDocx(normalizeResumeData(data));
    downloadBlob(
      new Blob([docx], {
        type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      }),
      `${safeName(versionName)}.docx`,
    );
    setStatus("DOCX exported — verify page count in Word");
    setActiveMenu(null);
  }

  async function printPdf() {
    if (!data) return;
    const saved = saveVersion({ quiet: true });
    const version = saved ?? current;
    setIsWorking(true);
    try {
      await document.fonts.ready;
      const pdf = await buildPdf(normalizeResumeData(data));
      downloadBlob(
        new Blob([pdf], { type: "application/pdf" }),
        `${safeName(version?.name ?? versionName)}.pdf`,
      );
      setStatus("PDF exported");
      setActiveMenu(null);
    } catch {
      setStatus("PDF export failed");
    } finally {
      setIsWorking(false);
    }
  }

  function exportJson() {
    if (!data) return;
    const blob = new Blob(
      [
        JSON.stringify(
          {
            profileName,
            targetRole,
            applicationCompany,
            applicationBrief,
            name: versionName,
            data,
          },
          null,
          2,
        ),
      ],
      { type: "application/json" },
    );
    downloadBlob(blob, `${safeName(versionName)}.json`);
    setStatus("Version JSON exported");
    setActiveMenu(null);
  }

  function exportWorkspace() {
    if (hasUnsavedChanges && !saveVersion({ quiet: true })) return;
    const state = workspaceRef.current;
    if (!state) return;
    downloadBlob(
      new Blob([serializeWorkspaceBackup(state)], { type: "application/json" }),
      `resume-workspace-${new Date().toISOString().slice(0, 10)}.json`,
    );
    setStatus("Workspace backed up");
    setActiveMenu(null);
  }

  function chooseWorkspaceRestore(mode: "merge" | "replace") {
    restoreModeRef.current = mode;
    workspaceImportRef.current?.click();
    setActiveMenu(null);
  }

  async function importWorkspace(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file || !workspaceRef.current) return;
    try {
      if (hasUnsavedChanges && !saveVersion({ quiet: true })) return;
      const parsed = parseWorkspaceBackup(await file.text());
      if (!parsed.ok) throw new Error(parsed.error);
      const mode = restoreModeRef.current;
      const confirmed = mode !== "replace" || window.confirm("Replace every local resume version with this backup?");
      if (!confirmed) return;
      const restored = restoreWorkspaceBackup(workspaceRef.current, parsed.backup, {
        mode,
        confirmReplace: mode === "replace",
      });
      const persisted = writeWorkspace(restored);
      applyWorkspaceState(persisted);
      loadVersion(persisted.versions[0].id, persisted.versions);
      setWorkspaceRecovery(null);
      setInvalidVersionCount(0);
      setStatus(mode === "replace" ? "Workspace replaced" : "Workspace merged");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Workspace restore failed");
    } finally {
      event.target.value = "";
    }
  }

  function downloadRecoveryData() {
    if (!workspaceRecovery) return;
    downloadBlob(
      new Blob([workspaceRecovery.raw], { type: "application/json" }),
      `resume-recovery-${new Date().toISOString().slice(0, 10)}.json`,
    );
  }

  function startFreshWorkspace() {
    if (!workspaceRecovery) return;
    const confirmed = window.confirm("Start a fresh workspace? The unreadable stored data will be left untouched for recovery.");
    if (!confirmed) return;
    try {
      archiveWorkspaceRecovery(workspaceRecovery);
      const state = writeWorkspace(createWorkspaceState(makeSeedVersions(), 5));
      setInvalidVersionCount(0);
      applyWorkspaceState(state);
      loadVersion(state.versions[0].id, state.versions);
      setStatus("Fresh workspace started; original data remains available for recovery");
    } catch {
      setStatus("Could not safely archive the damaged workspace");
      setSaveState("error");
    }
  }

  async function importJson(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const imported = parseImportedFile(text, file.name);
      if (!imported) {
        setStatus("Import failed");
        return;
      }
      setPendingImport(imported);
      setPendingImportName(file.name);
      setStatus("Import ready for review");
    } catch {
      setStatus("Import failed");
    } finally {
      event.target.value = "";
    }
  }

  function importRawJson() {
    try {
      const imported = parseImportedJson(JSON.parse(rawImportText));
      if (!imported) {
        setStatus("Import failed");
        return;
      }
      importResume(imported);
      setRawImportText("");
    } catch {
      setStatus("Import failed");
    }
  }

  function importResume(imported: ImportedResume) {
    createBlank(
      imported.profileName || "Imported",
      imported.targetRole || imported.profileName || "Imported",
      imported.name ? `${imported.name} Import` : "Imported Version",
      imported.data,
      imported.applicationCompany || "",
      imported.applicationBrief ?? emptyApplicationBrief(),
    );
    setPendingImport(null);
    setPendingImportName("");
    setIsImportPanelOpen(false);
  }

  function exportCsv() {
    if (!data) return;
    saveVersion();
    const version: ResumeVersion = {
      id: current?.id ?? 0,
      profileId: current?.profileId ?? 0,
      profileName,
      targetRole,
      applicationCompany,
      applicationBrief,
      name: versionName,
      data: normalizeResumeData(data),
      createdAt: current?.createdAt ?? timestamp(),
      updatedAt: timestamp(),
    };
    const csv = buildResumeCsv(version);
    downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8" }), `${safeName(version.name)}.csv`);
    setStatus("CSV exported");
    setActiveMenu(null);
  }

  const promptVersions = storedVersions.map((version) =>
    current?.id === version.id && data
      ? {
          ...version,
          profileName,
          targetRole,
          applicationCompany,
          applicationBrief,
          name: versionName,
          data: normalizeResumeData(data),
        }
      : version,
  );
  const rawImportPreview = useMemo(() => {
    if (!rawImportText.trim()) return null;
    try {
      return parseImportedJson(JSON.parse(rawImportText));
    } catch {
      return null;
    }
  }, [rawImportText]);
  if (!data) {
    return (
      <main className="empty-shell">
        <div className={workspaceRecovery ? "loading-panel recovery-panel" : "loading-panel"}>
          {workspaceRecovery ? (
            <>
              <span className="product-mark" aria-hidden="true"><Icon name="shield" /></span>
              <h1>Your stored workspace needs recovery</h1>
              <p>{workspaceRecovery.reason}</p>
              <p>The unreadable data has not been overwritten.</p>
              <div className="recovery-actions">
                <button onClick={downloadRecoveryData}><Icon name="upload" /> Download original data</button>
                <button className="danger-action" onClick={startFreshWorkspace}>Start a fresh workspace</button>
              </div>
            </>
          ) : (
            <>
              <span className="loader" />
              <p>{status}</p>
            </>
          )}
        </div>
      </main>
    );
  }

  const health = analyzeResumeHealth(data);
  const summaryWords = countWords(data.summary);
  const experienceBulletCount = data.experience.reduce(
    (total, item) => total + item.bullets.filter((bullet) => bullet.trim()).length,
    0,
  );
  const projectCount = data.projects.filter((item) => hasResumeItemContent(item)).length;

  return (
    <main className={isRailHidden ? "app-shell rail-collapsed" : "app-shell"}>
      <div className="app-content" inert={isPreviewExpanded || isImportPanelOpen ? true : undefined}>
        <a className="skip-link" href="#resume-editor-main">Skip to resume content</a>
        <header className="app-topbar no-print">
          <div className="topbar-brand-group">
            <button
              className="mobile-menu-button"
              onClick={() => setIsMobileRailOpen(true)}
              aria-label="Open workflow and versions"
            >
              <Icon name="more" />
            </button>
            <div className="product-title">
              <span className="product-mark" aria-hidden="true"><Icon name="document" /></span>
              <div>
                <h1>Resume Workspace</h1>
                <p>Private, local-first editing</p>
              </div>
            </div>
          </div>

          <div className="command-bar">
            <span className={`save-state ${saveState}`} role="status" aria-live="polite">
              <Icon name={saveState === "error" ? "shield" : "check"} /> {statusLabel}
            </span>
            <button onClick={openPreview} disabled={!canDownload}>
              <Icon name="expand" /> Preview
            </button>

            <div className="command-menu">
              <button
                aria-expanded={activeMenu === "export"}
                aria-haspopup="true"
                onClick={() => setActiveMenu((menu) => menu === "export" ? null : "export")}
              >
                Export <Icon name="chevronDown" />
              </button>
              {activeMenu === "export" && (
                <div className="menu-panel" role="group" aria-label="Export options">
                  <button className="menu-item" onClick={printPdf} disabled={!canDownload || isWorking}>
                    <Icon name="pdf" /><span><strong>PDF</strong><small>{health.pdf.pageCount} {health.pdf.pageCount === 1 ? "page" : "pages"} · {health.fontSize.toFixed(1)}pt</small></span>
                  </button>
                  <button className="menu-item" onClick={downloadDocx} disabled={isWorking}>
                    <Icon name="docx" /><span><strong>DOCX</strong><small>May exceed one page in Word</small></span>
                  </button>
                  <button className="menu-item" onClick={exportCsv} disabled={isWorking}>
                    <Icon name="sheet" /><span><strong>CSV</strong><small>Structured version data</small></span>
                  </button>
                  <button className="menu-item" onClick={exportJson} disabled={isWorking}>
                    <Icon name="code" /><span><strong>Version JSON</strong><small>Includes this version's Job Brief</small></span>
                  </button>
                </div>
              )}
            </div>

            <div className="command-menu">
              <button
                ref={importOpenRef}
                aria-expanded={activeMenu === "more"}
                aria-haspopup="true"
                onClick={() => setActiveMenu((menu) => menu === "more" ? null : "more")}
                aria-label="More workspace actions"
              >
                More <Icon name="chevronDown" />
              </button>
              {activeMenu === "more" && (
                <div className="menu-panel menu-panel-right" role="group" aria-label="Workspace actions">
                  <button className="menu-item" onClick={() => { setActiveMenu(null); setIsImportPanelOpen(true); }}>
                    <Icon name="upload" /><span><strong>Import resume</strong><small>JSON, CSV, or pasted AI JSON</small></span>
                  </button>
                  <button className="menu-item" onClick={exportWorkspace}>
                    <Icon name="shield" /><span><strong>Backup workspace</strong><small>All versions and Job Briefs</small></span>
                  </button>
                  <button className="menu-item" onClick={() => chooseWorkspaceRestore("merge")}>
                    <Icon name="plus" /><span><strong>Restore and merge</strong><small>Creates new IDs without overwriting</small></span>
                  </button>
                  <button className="menu-item" onClick={() => chooseWorkspaceRestore("replace")}>
                    <Icon name="arrows" /><span><strong>Replace from backup</strong><small>Requires confirmation</small></span>
                  </button>
                  <button className="menu-item" onClick={() => { setActiveMenu(null); createBlank("General", "General", "Sample Resume", cloneStarterResume("General")); }} disabled={isWorking}>
                    <Icon name="folder" /><span><strong>Load sample</strong><small>Creates a new local version</small></span>
                  </button>
                  <button className="menu-item danger-action" onClick={() => { setActiveMenu(null); deleteCurrent(); }} disabled={!current || versions.length <= 1 || isWorking}>
                    <Icon name="trash" /><span><strong>Delete current version</strong><small>Keeps at least one version</small></span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <div className="app-body">
          {isMobileRailOpen && <button className="sidebar-backdrop" aria-label="Close workflow and versions" onClick={() => setIsMobileRailOpen(false)} />}
          <aside className={`${isRailHidden ? "version-rail collapsed" : "version-rail"}${isMobileRailOpen ? " mobile-open" : ""} no-print`} aria-label="Resume workflow">
            <div className="rail-scroll">
              <div className="rail-toolbar">
                <span>Workspace</span>
                <button onClick={() => { setIsRailHidden(true); setIsMobileRailOpen(false); }} title="Close sidebar" aria-label="Close sidebar">
                  <Icon name="chevronLeft" /> Close
                </button>
              </div>

              <RailGroup title="Workflow">
                <RailButton active={activeTab === "content"} icon="document" label="Resume Content" onClick={() => { setActiveTab("content"); setIsMobileRailOpen(false); }} />
                <RailButton active={activeTab === "aiPrompt"} icon="spark" label="AI Prompt & Job Brief" onClick={() => { setActiveTab("aiPrompt"); setIsMobileRailOpen(false); }} />
                <RailButton active={activeTab === "notes"} icon="clipboard" label="Raw Notes" onClick={() => { setActiveTab("notes"); setIsMobileRailOpen(false); }} />
              </RailGroup>

              <RailGroup
                title={`Versions · ${workspaceState?.versions.length ?? versions.length}`}
                action={<button className="rail-add-button" onClick={addVersion} disabled={isWorking}><Icon name="plus" /> New</button>}
              >
                <div className="version-list">
                  {versions.map((item, index) => (
                    <article className={current?.id === item.id ? "version-row active" : "version-row"} key={item.id}>
                      <button className="version-main" disabled={isWorking} onClick={() => switchVersion(item.id)} aria-current={current?.id === item.id ? "page" : undefined}>
                        <span className={`version-color color-${index % 4}`} />
                        <span className="version-file"><Icon name="document" /></span>
                        <span className="version-copy"><strong>{item.name}</strong><span>{item.targetRole || "Target role"}</span></span>
                        <span className={current?.id === item.id ? "version-state active" : "version-state"}>{current?.id === item.id ? "Editing" : "Saved"}</span>
                      </button>
                      <button className="version-delete" disabled={isWorking || versions.length <= 1} onClick={() => deleteVersion(item.id, item.name)} title={`Delete ${item.name}`} aria-label={`Delete ${item.name}`}><Icon name="trash" /></button>
                    </article>
                  ))}
                </div>
              </RailGroup>

              {invalidVersionCount > 0 && (
                <div className="recovery-notice" role="status">
                  <strong>{invalidVersionCount} damaged version{invalidVersionCount === 1 ? "" : "s"} isolated</strong>
                  <p>Healthy versions remain available.</p>
                  {workspaceRecovery && <button onClick={downloadRecoveryData}>Download original data</button>}
                </div>
              )}
              {workspaceRecovery && invalidVersionCount === 0 && (
                <div className="recovery-notice" role="status">
                  <strong>Recovery copy preserved</strong>
                  <p>Your original unreadable workspace remains available.</p>
                  <button onClick={downloadRecoveryData}>Download original data</button>
                </div>
              )}

              <div className="privacy-card"><Icon name="cloud" /><p>Stored only in this browser.</p><span>No account or upload required.</span></div>
            </div>
          </aside>

          <section className="workspace no-print" id="resume-editor-main" tabIndex={-1}>
            {isRailHidden && <div className="sidebar-restore-bar"><button onClick={() => setIsRailHidden(false)} aria-label="Show sidebar"><Icon name="chevronRight" /> Show sidebar</button></div>}

            <div className={activeTab === "content" ? "editor-grid" : "editor-grid content-only"}>
              <section className="editor-pane">
                <div className="content-shell">
                  <div className="content-header">
                    <div>
                      <span className="eyebrow">{activeTab === "content" ? "Resume editor" : activeTab === "notes" ? "Source material" : "Application workspace"}</span>
                      <h2>{activeTab === "aiPrompt" ? "AI Prompt & Job Brief" : activeTab === "notes" ? "Raw Notes" : versionName || "Untitled Resume"}</h2>
                      <p>{targetRole || "Target role"}{applicationCompany ? ` · ${applicationCompany}` : ""}</p>
                    </div>
                    <button className="secondary-action" onClick={() => createBlank(profileName, targetRole, `${versionName} Copy`, data, applicationCompany, applicationBrief)} disabled={isWorking}><Icon name="copy" /> Duplicate</button>
                  </div>

                  <div className="identity-fields">
                    <label>Profile<input name="profile-name" autoComplete="off" value={profileName} onChange={(event) => setProfileName(event.target.value)} /></label>
                    <label>Target role<input name="target-role" autoComplete="organization-title" value={targetRole} onChange={(event) => setTargetRole(event.target.value)} /></label>
                    <label>Application company<input name="application-company" autoComplete="organization" value={applicationCompany} onChange={(event) => setApplicationCompany(event.target.value)} /></label>
                    <label>Version<input name="version-name" autoComplete="off" value={versionName} onChange={(event) => setVersionName(event.target.value)} /></label>
                  </div>

                  {activeTab === "content" && (
                    <>
                      <nav className="section-jump" aria-label="Resume sections">
                        {RESUME_SECTION_LINKS.map((section) => <a href={`#${section.id}`} key={section.id}>{section.label}</a>)}
                      </nav>
                      <div className="health-inline"><DocumentHealth health={health} compact /></div>
                    </>
                  )}

                  {activeTab === "content" ? (
                    <ContentEditor data={data} setData={setData} health={health} summaryWords={summaryWords} experienceBulletCount={experienceBulletCount} projectCount={projectCount} />
                  ) : activeTab === "notes" ? (
                    <RawNotesEditor data={data} setData={setData} />
                  ) : (
                    <AiPromptPanel
                      versions={promptVersions}
                      selectedVersionId={aiVersionId ?? current?.id ?? versions[0]?.id ?? null}
                      onSelectVersion={(id) => { setAiVersionId(id); switchVersion(id); }}
                      onUpdateBrief={setApplicationBrief}
                      onUpdateTargetRole={setTargetRole}
                      onUpdateCompany={setApplicationCompany}
                      onCopied={() => setStatus("Prompt copied")}
                      onCopyFailed={() => setStatus("Clipboard unavailable — select the prompt and copy manually")}
                    />
                  )}
                </div>
              </section>

              {activeTab === "content" && (
                <aside className="preview-column content-preview" aria-label="Layout overview and document health">
                  <section className="preview-pane">
                    <div className="preview-head"><div><span className="eyebrow">Layout overview</span><h2>A4 · {health.pdf.pageCount} {health.pdf.pageCount === 1 ? "page" : "pages"}</h2></div><button className="icon-button" onClick={openPreview} aria-label="Expand preview"><Icon name="expand" /></button></div>
                    <ResumePreview data={data} />
                    {!health.fitsOnePage && <p className="preview-overflow">This layout exports as {health.pdf.pageCount} pages at {PDF_MIN_FONT_SIZE}pt. PDF export remains available.</p>}
                  </section>
                  <DocumentHealth health={health} />
                </aside>
              )}
            </div>
          </section>
        </div>
      </div>

      <input ref={importRef} hidden type="file" name="resume-import" accept="application/json,text/csv,.json,.csv" onChange={importJson} />
      <input ref={workspaceImportRef} hidden type="file" name="workspace-import" accept="application/json,.json" onChange={importWorkspace} />

      <section className="print-surface">
        <ResumePreview data={data} />
      </section>

      {isPreviewExpanded && (
        <div className="modal-backdrop no-print" onMouseDown={(event) => { if (event.target === event.currentTarget) setIsPreviewExpanded(false); }}>
          <section ref={previewDialogRef} className="modal-panel preview-modal" role="dialog" aria-modal="true" aria-labelledby="preview-dialog-title" tabIndex={-1}>
            <div className="preview-modal-head">
              <div><span className="eyebrow">Export layout</span><h2 id="preview-dialog-title">A4 resume preview</h2></div>
              <div className="preview-controls">
                <label>Zoom<select value={previewZoom} onChange={(event) => setPreviewZoom(event.target.value as typeof previewZoom)}><option value="fit">Fit</option><option value="100">100%</option><option value="125">125%</option></select></label>
                <button ref={previewCloseRef} onClick={() => setIsPreviewExpanded(false)}>Close</button>
              </div>
            </div>
            {!health.fitsOnePage && <div className="preview-overflow" role="status">This layout exports as {health.pdf.pageCount} pages at {PDF_MIN_FONT_SIZE}pt. PDF export remains available.</div>}
            <div className={`preview-modal-body zoom-${previewZoom}`}><ResumePreview data={data} /></div>
          </section>
        </div>
      )}

      {isImportPanelOpen && (
        <div className="modal-backdrop no-print" onMouseDown={(event) => { if (event.target === event.currentTarget) setIsImportPanelOpen(false); }}>
          <section ref={importDialogRef} className="modal-panel import-panel" role="dialog" aria-modal="true" aria-labelledby="import-dialog-title" tabIndex={-1}>
            <div className="preview-modal-head">
              <div><span className="eyebrow">Create a new version</span><h2 id="import-dialog-title">Import resume data</h2></div>
              <button onClick={() => setIsImportPanelOpen(false)}>Close</button>
            </div>
            <div
              className="import-mode-tabs"
              role="tablist"
              aria-label="Import options"
              onKeyDown={(event) => {
                if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                event.preventDefault();
                const nextMode = importMode === "file" ? "raw" : "file";
                setImportMode(nextMode);
                window.requestAnimationFrame(() => document.getElementById(`import-${nextMode}-tab`)?.focus());
              }}
            >
              <button id="import-file-tab" className={importMode === "file" ? "active" : ""} role="tab" aria-controls="import-file-panel" aria-selected={importMode === "file"} tabIndex={importMode === "file" ? 0 : -1} onClick={() => setImportMode("file")}>Import file</button>
              <button id="import-raw-tab" className={importMode === "raw" ? "active" : ""} role="tab" aria-controls="import-raw-panel" aria-selected={importMode === "raw"} tabIndex={importMode === "raw" ? 0 : -1} onClick={() => setImportMode("raw")}>Paste AI JSON</button>
            </div>
            {importMode === "file" ? (
              <div className="import-panel-body" id="import-file-panel" role="tabpanel" aria-labelledby="import-file-tab">
                <button className="import-primary-action" onClick={() => importRef.current?.click()} disabled={isWorking}><Icon name="upload" /> Choose JSON or CSV</button>
                <p>Nothing is changed until you review and confirm the new version.</p>
                {pendingImport && <ImportPreview imported={pendingImport} sourceLabel={pendingImportName} />}
                <div className="import-actions"><button onClick={() => pendingImport && importResume(pendingImport)} disabled={!pendingImport || isWorking}>Import as new version</button><button onClick={() => setIsImportPanelOpen(false)}>Cancel</button></div>
              </div>
            ) : (
              <div className="import-panel-body" id="import-raw-panel" role="tabpanel" aria-labelledby="import-raw-tab">
                <label>Import-ready JSON<textarea name="resume-import-raw-json" value={rawImportText} onChange={(event) => setRawImportText(event.target.value)} placeholder="Paste the JSON returned by your AI workflow…" rows={10} /></label>
                {rawImportText.trim() && (rawImportPreview ? <ImportPreview imported={rawImportPreview} sourceLabel="Pasted JSON" /> : <p className="import-error" role="alert">This JSON is not yet in a supported resume format.</p>)}
                <div className="import-actions"><button onClick={importRawJson} disabled={isWorking || !rawImportPreview}><Icon name="code" /> Import as new version</button><button onClick={() => setIsImportPanelOpen(false)}>Cancel</button></div>
              </div>
            )}
          </section>
        </div>
      )}
    </main>
  );
}

function ContentEditor({
  data,
  setData,
  health,
  summaryWords,
  experienceBulletCount,
  projectCount,
}: {
  data: ResumeData;
  setData: (value: ResumeData) => void;
  health: ResumeHealth;
  summaryWords: number;
  experienceBulletCount: number;
  projectCount: number;
}) {
  return (
    <div className="form-stack">
      <section className="form-section compact-section" id="section-header" data-resume-section="header">
        <div className="section-head">
          <div className="section-title">
            <Icon name="user" />
            <h2>Header</h2>
          </div>
          <span className={health.issues.some((issue) => issue.section === "header") ? "section-badge warning" : "section-badge ready"}>
            {health.issues.some((issue) => issue.section === "header") ? "Needs details" : "Complete"}
          </span>
        </div>
        <div className="field-grid">
          {(["fullName", "headline", "location", "email", "phone", "links"] as const).map((field) => (
            <label key={field}>
              {labelize(field)}
              <input
                {...contactInputProps(field)}
                value={data.contact[field]}
                onChange={(event) =>
                  setData({
                    ...data,
                    contact: { ...data.contact, [field]: event.target.value },
                  })
                }
              />
            </label>
          ))}
        </div>
      </section>

      <section className="form-section compact-section" id="section-summary" data-resume-section="summary">
        <div className="section-head">
          <div className="section-title">
            <Icon name="education" />
            <h2>Summary</h2>
          </div>
          <span className={summaryWords > 0 ? "section-badge ready" : "section-badge warning"}>
            {summaryWords > 0 ? `${summaryWords} words` : "Add summary"}
          </span>
        </div>
        <textarea
          aria-label="Professional summary"
          name="resume-summary"
          rows={5}
          value={data.summary}
          onChange={(event) => setData({ ...data, summary: event.target.value })}
        />
        <p className="section-meter">Keep this concise, specific, and supported by the experience below.</p>
      </section>

      <ResumeItemsEditor
        title="Experience"
        items={data.experience}
        onChange={(items) => setData({ ...data, experience: items })}
        badge={`${experienceBulletCount} bullets`}
      />
      <ResumeItemsEditor title="Projects" items={data.projects} onChange={(items) => setData({ ...data, projects: items })} badge={`${projectCount} items`} />
      <EducationEditor items={data.education} onChange={(items) => setData({ ...data, education: items })} />
      <SkillsEditor data={data} setData={setData} />
    </div>
  );
}

function RawNotesEditor({
  data,
  setData,
}: {
  data: ResumeData;
  setData: (value: ResumeData) => void;
}) {
  return (
    <div className="form-stack">
      <ResumeItemsEditor
        title="Experience Notes"
        items={data.experience}
        onChange={(items) => setData({ ...data, experience: items })}
        notesOnly
      />
      <ResumeItemsEditor
        title="Project Notes"
        items={data.projects}
        onChange={(items) => setData({ ...data, projects: items })}
        notesOnly
      />
    </div>
  );
}

function AiPromptPanel({
  versions,
  selectedVersionId,
  onSelectVersion,
  onUpdateBrief,
  onUpdateTargetRole,
  onUpdateCompany,
  onCopied,
  onCopyFailed,
}: {
  versions: ResumeVersion[];
  selectedVersionId: number | null;
  onSelectVersion: (id: number) => void;
  onUpdateBrief: (brief: ApplicationBrief) => void;
  onUpdateTargetRole: (role: string) => void;
  onUpdateCompany: (company: string) => void;
  onCopied: () => void;
  onCopyFailed: () => void;
}) {
  const selectedVersion = versions.find((version) => version.id === selectedVersionId) ?? versions[0] ?? null;
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "failed">("idle");
  const brief = selectedVersion?.applicationBrief ?? emptyApplicationBrief();
  const coverage = selectedVersion
    ? analyzeJobKeywordCoverage(brief.jobDescription, selectedVersion.data)
    : { matched: [], missing: [] };

  const prompt = selectedVersion
    ? buildAiPrompt({
        version: selectedVersion,
        targetRole: selectedVersion.targetRole,
        applicationCompany: selectedVersion.applicationCompany ?? "",
        jobDescription: brief.jobDescription,
        performanceReview: brief.performanceEvidence,
      })
    : "";

  useEffect(() => {
    setCopyStatus("idle");
  }, [brief.jobDescription, brief.performanceEvidence, selectedVersion?.id, selectedVersion?.targetRole]);

  async function copyPrompt() {
    if (!prompt) return;
    try {
      await navigator.clipboard.writeText(prompt);
      setCopyStatus("copied");
      onCopied();
    } catch {
      setCopyStatus("failed");
      onCopyFailed();
    }
  }

  return (
    <section className="form-section ai-prompt-panel">
      <div className="section-head">
        <h2>AI Prompt</h2>
        <button onClick={copyPrompt} disabled={!prompt}>
          {copyStatus === "copied" ? "Copied" : "Copy Prompt"}
        </button>
      </div>
      {copyStatus === "failed" && <p className="copy-status error" role="alert">Clipboard access failed. Select the generated prompt below and copy it manually.</p>}

      <div className="prompt-workflow-card" aria-label="Prompt workflow">
        <h3>
          <Icon name="spark" />
          AI Prompt Workflow
        </h3>
        <div className="prompt-steps">
          {["Paste JD", "Review gaps", "Answer evidence questions", "Generate import-ready JSON", "Import final version"].map(
            (step, index) => (
              <span key={step}>
                <strong>{index + 1}</strong>
                {step}
              </span>
            ),
          )}
        </div>
      </div>

      <div className="field-grid">
        <label>
          Resume version
          <select
            name="prompt-resume-version"
            value={selectedVersion?.id ?? ""}
            onChange={(event) => onSelectVersion(Number(event.target.value))}
          >
            {versions.map((version) => (
              <option key={version.id} value={version.id}>
                {version.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Target role
          <input name="prompt-target-role" autoComplete="organization-title" value={selectedVersion?.targetRole ?? ""} onChange={(event) => onUpdateTargetRole(event.target.value)} />
        </label>
        <label>
          Application company
          <input name="prompt-company" autoComplete="organization" value={selectedVersion?.applicationCompany ?? ""} onChange={(event) => onUpdateCompany(event.target.value)} />
        </label>
        <label>
          Job posting URL <span className="optional-label">Optional</span>
          <input
            name="job-source-url"
            type="url"
            autoComplete="url"
            value={brief.sourceUrl}
            onChange={(event) => onUpdateBrief({ ...brief, sourceUrl: event.target.value })}
            placeholder="https://company.example/jobs/…"
          />
        </label>
      </div>

      <label>
        Job description
        <textarea
          name="job-description"
          rows={11}
          value={brief.jobDescription}
          onChange={(event) => onUpdateBrief({ ...brief, jobDescription: event.target.value })}
          placeholder="Paste the job description. It stays with this version and never leaves your browser…"
        />
      </label>

      <section className="keyword-card" aria-labelledby="keyword-coverage-title">
        <div className="keyword-card-head">
          <div><span className="eyebrow">Local analysis</span><h3 id="keyword-coverage-title">Keyword coverage hints</h3></div>
          <span>{coverage.matched.length + coverage.missing.length} candidates</span>
        </div>
        {!brief.jobDescription.trim() ? (
          <p>Paste a job description to compare its recurring, meaningful terms with the visible resume text.</p>
        ) : coverage.matched.length + coverage.missing.length === 0 ? (
          <p>No useful recurring terms were found yet. Add more of the job description for a stronger comparison.</p>
        ) : (
          <div className="keyword-columns">
            <div><h4>Covered</h4><div className="keyword-list">{coverage.matched.length ? coverage.matched.map((keyword) => <span className="keyword-chip matched" key={keyword}>{keyword}</span>) : <span className="keyword-empty">No matches yet</span>}</div></div>
            <div><h4>Missing candidates</h4><div className="keyword-list">{coverage.missing.length ? coverage.missing.map((keyword) => <span className="keyword-chip missing" key={keyword}>{keyword}</span>) : <span className="keyword-empty">All candidates covered</span>}</div></div>
          </div>
        )}
        <p className="keyword-disclaimer">This is a local text comparison, not an official ATS score. Nothing is rewritten or uploaded.</p>
      </section>

      <label>
        Historical performance evidence
        <textarea
          name="performance-review"
          rows={7}
          value={brief.performanceEvidence}
          onChange={(event) => onUpdateBrief({ ...brief, performanceEvidence: event.target.value })}
          placeholder="Paste past performance reviews, manager feedback, KPI notes, wins, or promotion evidence here…"
        />
      </label>

      <div className="copy-box" aria-label="Generated AI prompt">
        <div className="copy-box-head">
          <span>resume-tailor-skill-prompt.md</span>
          <button onClick={copyPrompt} disabled={!prompt}>
            Copy
          </button>
        </div>
        <pre>{prompt || "Select a resume version to generate the prompt."}</pre>
      </div>
    </section>
  );
}

function ResumeItemsEditor({
  title,
  items,
  onChange,
  notesOnly = false,
  badge,
}: {
  title: string;
  items: ResumeItem[];
  onChange: (items: ResumeItem[]) => void;
  notesOnly?: boolean;
  badge?: string;
}) {
  const update = (index: number, patch: Partial<ResumeItem>) => {
    onChange(items.map((item, itemIndex) => (itemIndex === index ? { ...item, ...patch } : item)));
  };

  return (
    <section className="form-section" id={`section-${sectionKeyFromTitle(title)}`} data-resume-section={sectionKeyFromTitle(title)}>
      <div className="section-head">
        <div className="section-title">
          <Icon name={title.toLowerCase().includes("project") ? "folder" : "briefcase"} />
          <h2>{title}</h2>
        </div>
        <div className="section-actions">
          {badge && <span className="section-badge">{badge}</span>}
          <button onClick={() => onChange([...items, blankExperience()])}>
            <Icon name="plus" /> Add
          </button>
        </div>
      </div>

      <div className="item-list">
        {items.map((item, index) => {
          const bulletCount = item.bullets.filter((bullet) => bullet.trim()).length;
          const primaryLabel = item.organization || item.role || `${title} ${index + 1}`;
          const secondaryLabel = [item.role, item.location].filter(Boolean).join(" · ") || "Add role, location, impact, and bullets";

          return (
            <CollapsibleEditorItem
              key={item.id}
              defaultExpanded={index === 0 || !hasResumeItemContent(item)}
              summary={
                <>
                  <span>
                    <strong>{primaryLabel}</strong>
                    <span>{secondaryLabel}</span>
                  </span>
                  <span className="item-summary-meta">
                    {notesOnly ? "Notes" : `${bulletCount} bullets`}
                    <span className="item-disclosure"><Icon name="chevronRight" /></span>
                  </span>
                </>
              }
            >
            {!notesOnly && (
              <>
                <div className="field-grid item-title-grid">
                  <label>
                    Company / Organization
                    <input name={`${sectionKeyFromTitle(title)}-${index}-organization`} autoComplete="organization" value={item.organization} onChange={(event) => update(index, { organization: event.target.value })} />
                  </label>
                  <label>
                    Location
                    <input name={`${sectionKeyFromTitle(title)}-${index}-location`} autoComplete="address-level2" value={item.location} onChange={(event) => update(index, { location: event.target.value })} />
                  </label>
                  <label>
                    Role title
                    <input name={`${sectionKeyFromTitle(title)}-${index}-role`} autoComplete="organization-title" value={item.role} onChange={(event) => update(index, { role: event.target.value })} />
                  </label>
                  <label>
                    Start
                    <input name={`${sectionKeyFromTitle(title)}-${index}-start`} autoComplete="off" value={item.start} onChange={(event) => update(index, { start: event.target.value })} />
                  </label>
                  <label>
                    End
                    <input name={`${sectionKeyFromTitle(title)}-${index}-end`} autoComplete="off" value={item.end} onChange={(event) => update(index, { end: event.target.value })} />
                  </label>
                  <label>
                    Keywords
                    <input name={`${sectionKeyFromTitle(title)}-${index}-keywords`} autoComplete="off" value={item.keywords} onChange={(event) => update(index, { keywords: event.target.value })} />
                  </label>
                </div>
                <label>
                  Impact
                  <input name={`${sectionKeyFromTitle(title)}-${index}-impact`} autoComplete="off" value={item.impact} onChange={(event) => update(index, { impact: event.target.value })} />
                </label>
              </>
            )}

            <label>
              Raw description
              <textarea
                name={`${sectionKeyFromTitle(title)}-${index}-raw-description`}
                rows={notesOnly ? 6 : 3}
                value={item.originalDescription}
                onChange={(event) => update(index, { originalDescription: event.target.value })}
              />
            </label>

            {!notesOnly && (
              <div className="bullet-list">
                {item.bullets.map((bullet, bulletIndex) => (
                  <div className="bullet-editor-row" key={`${item.id}-${bulletIndex}`}>
                    <label>
                      Bullet {bulletIndex + 1}
                      <textarea
                        name={`${sectionKeyFromTitle(title)}-${index}-bullet-${bulletIndex + 1}`}
                        autoComplete="off"
                        rows={2}
                        value={bullet}
                        onChange={(event) => {
                          const bullets = [...item.bullets];
                          bullets[bulletIndex] = event.target.value;
                          update(index, { bullets });
                        }}
                      />
                    </label>
                    <button
                      className="bullet-remove"
                      type="button"
                      onClick={() => update(index, { bullets: item.bullets.filter((_, itemIndex) => itemIndex !== bulletIndex) })}
                      aria-label={`Remove bullet ${bulletIndex + 1}`}
                      title={`Remove bullet ${bulletIndex + 1}`}
                    >
                      <Icon name="trash" />
                    </button>
                  </div>
                ))}
                <button onClick={() => update(index, { bullets: [...item.bullets, ""] })}>
                  <Icon name="plus" /> Bullet
                </button>
              </div>
            )}

            <div className="item-actions">
              <button disabled={index === 0} onClick={() => onChange(move(items, index, index - 1))}>
                <Icon name="arrows" /> Up
              </button>
              <button disabled={index === items.length - 1} onClick={() => onChange(move(items, index, index + 1))}>
                Down
              </button>
              <button onClick={() => onChange(items.filter((_, itemIndex) => itemIndex !== index))}>Remove</button>
            </div>
            </CollapsibleEditorItem>
          );
        })}
      </div>
    </section>
  );
}

function CollapsibleEditorItem({
  defaultExpanded,
  summary,
  children,
}: {
  defaultExpanded: boolean;
  summary: React.ReactNode;
  children: React.ReactNode;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  return (
    <details className="edit-item" open={expanded} onToggle={(event) => setExpanded(event.currentTarget.open)}>
      <summary className="edit-item-summary">{summary}</summary>
      {children}
    </details>
  );
}

function EducationEditor({
  items,
  onChange,
}: {
  items: EducationItem[];
  onChange: (items: EducationItem[]) => void;
}) {
  const update = (index: number, patch: Partial<EducationItem>) => {
    onChange(items.map((item, itemIndex) => (itemIndex === index ? { ...item, ...patch } : item)));
  };

  return (
    <section className="form-section" id="section-education" data-resume-section="education">
      <div className="section-head">
        <div className="section-title">
          <Icon name="education" />
          <h2>Education</h2>
        </div>
        <div className="section-actions">
          <span className={items.length > 0 ? "section-badge ready" : "section-badge warning"}>
            {items.length > 0 ? `${items.length} item${items.length === 1 ? "" : "s"}` : "Add education"}
          </span>
          <button onClick={() => onChange([...items, blankEducation()])}>
            <Icon name="plus" /> Add
          </button>
        </div>
      </div>

      <div className="item-list">
        {items.map((item, index) => (
          <CollapsibleEditorItem
            key={item.id}
            defaultExpanded={index === 0 || !item.school}
            summary={
              <>
              <span>
                <strong>{item.school || `Education ${index + 1}`}</strong>
                <span>{[item.degree, item.location].filter(Boolean).join(" · ") || "Add school, degree, location, and details"}</span>
              </span>
              <span className="item-summary-meta">
                {item.end || item.start || "Dates"}
                <span className="item-disclosure"><Icon name="chevronRight" /></span>
              </span>
              </>
            }
          >
            <div className="field-grid item-title-grid">
              <label>
                School
                <input name={`education-${index}-school`} autoComplete="organization" value={item.school} onChange={(event) => update(index, { school: event.target.value })} />
              </label>
              <label>
                Location
                <input name={`education-${index}-location`} autoComplete="address-level2" value={item.location} onChange={(event) => update(index, { location: event.target.value })} />
              </label>
              <label>
                Degree
                <input name={`education-${index}-degree`} autoComplete="off" value={item.degree} onChange={(event) => update(index, { degree: event.target.value })} />
              </label>
              <label>
                Start
                <input name={`education-${index}-start`} autoComplete="off" value={item.start} onChange={(event) => update(index, { start: event.target.value })} />
              </label>
              <label>
                End
                <input name={`education-${index}-end`} autoComplete="off" value={item.end} onChange={(event) => update(index, { end: event.target.value })} />
              </label>
            </div>
            <label>
              Details
              <textarea
                name={`education-${index}-details`}
                rows={3}
                value={item.details}
                onChange={(event) => update(index, { details: event.target.value })}
              />
            </label>
            <div className="item-actions">
              <button disabled={index === 0} onClick={() => onChange(move(items, index, index - 1))}>
                <Icon name="arrows" /> Up
              </button>
              <button disabled={index === items.length - 1} onClick={() => onChange(move(items, index, index + 1))}>
                Down
              </button>
              <button onClick={() => onChange(items.filter((_, itemIndex) => itemIndex !== index))}>Remove</button>
            </div>
          </CollapsibleEditorItem>
        ))}
      </div>
    </section>
  );
}

function SkillsEditor({
  data,
  setData,
}: {
  data: ResumeData;
  setData: (value: ResumeData) => void;
}) {
  return (
    <section className="form-section" id="section-skills" data-resume-section="skills">
      <div className="section-head">
        <div className="section-title">
          <Icon name="code" />
          <h2>Skills</h2>
        </div>
        <span className={data.hardSkills.length > 0 ? "section-badge ready" : "section-badge warning"}>
          {data.hardSkills.length > 0 ? `${data.hardSkills.length + data.softSkills.length + data.languages.length} tags` : "Add skills"}
        </span>
      </div>
      <div className="skill-grid">
        <TagEditor
          label="Hard skills"
          name="hard-skills"
          values={data.hardSkills}
          onChange={(hardSkills) => setData({ ...data, hardSkills })}
        />
        <TagEditor
          label="Soft skills"
          name="soft-skills"
          values={data.softSkills}
          onChange={(softSkills) => setData({ ...data, softSkills })}
        />
        <div data-resume-section="languages">
          <TagEditor
            label="Languages"
            name="languages"
            values={data.languages}
            onChange={(languages) => setData({ ...data, languages })}
          />
        </div>
      </div>
    </section>
  );
}

function TagEditor({
  label,
  name,
  values,
  onChange,
}: {
  label: string;
  name: string;
  values: string[];
  onChange: (values: string[]) => void;
}) {
  const [draft, setDraft] = useState("");
  const inputId = `${name}-tag-input`;

  const commit = (value: string) => {
    const incoming = value
      .split(/[,;\n]/)
      .map((item) => item.trim())
      .filter(Boolean);
    if (incoming.length === 0) return;
    const seen = new Set(values.map((item) => item.toLocaleLowerCase()));
    const next = [...values];
    incoming.forEach((item) => {
      const key = item.toLocaleLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        next.push(item);
      }
    });
    onChange(next);
    setDraft("");
  };

  return (
    <div className="tag-editor" role="group" aria-labelledby={`${inputId}-label`}>
      <label id={`${inputId}-label`} htmlFor={inputId}>{label}</label>
      <div className="tag-list">
        {values.map((value) => (
          <span className="tag-chip" key={value}>
            {value}
            <button
              type="button"
              onClick={() => onChange(values.filter((item) => item !== value))}
              aria-label={`Remove ${value}`}
            >
              ×
            </button>
          </span>
        ))}
        <input
          className="tag-input"
          id={inputId}
          name={name}
          autoComplete="off"
          value={draft}
          placeholder={values.length === 0 ? "Type a skill, then press Enter…" : "Add another…"}
          onBlur={() => commit(draft)}
          onChange={(event) => {
            const nextValue = event.target.value;
            if (/[,;\n]/.test(nextValue)) commit(nextValue);
            else setDraft(nextValue);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === ",") {
              event.preventDefault();
              commit(draft);
            } else if (event.key === "Backspace" && draft.length === 0 && values.length > 0) {
              onChange(values.slice(0, -1));
            }
          }}
        />
      </div>
      <p className="tag-help">Press Enter or comma to add. Paste a comma-separated list anytime.</p>
    </div>
  );
}

function ImportPreview({ imported, sourceLabel }: { imported: ImportedResume; sourceLabel: string }) {
  const normalized = normalizeResumeData(imported.data);
  const itemCount = normalized.experience.length + normalized.projects.length + normalized.education.length;
  return (
    <section className="import-preview" aria-label="Import preview">
      <span className="eyebrow">Ready to import · {sourceLabel}</span>
      <h3>{imported.name || normalized.contact.fullName || "Imported resume"}</h3>
      <p>{imported.targetRole || normalized.contact.headline || "No target role"}</p>
      <dl>
        <div><dt>Name</dt><dd>{normalized.contact.fullName || "Missing"}</dd></div>
        <div><dt>Items</dt><dd>{itemCount}</dd></div>
        <div><dt>Skills</dt><dd>{normalized.hardSkills.length + normalized.softSkills.length + normalized.languages.length}</dd></div>
      </dl>
    </section>
  );
}

function ResumePreview({ data }: { data: ResumeData }) {
  const layout = buildResumeLayout(data);
  const pageCount = Math.max(
    1,
    ...layout.lines.map((line) => line.page + 1),
    ...layout.rules.map((rule) => rule.page + 1),
    ...layout.dots.map((dot) => dot.page + 1),
  );

  return (
    <div className="resume-page-stack" role="group" aria-label={`Resume export preview · ${pageCount} page${pageCount === 1 ? "" : "s"}`}>
      {Array.from({ length: pageCount }, (_, page) => (
        <article className="resume-page" key={`preview-page-${page}`}>
          <svg
            aria-label={`Resume export preview · page ${page + 1} of ${pageCount}`}
            className="resume-sheet"
            role="img"
            viewBox={`0 0 ${PDF_PAGE_WIDTH} ${PDF_PAGE_HEIGHT}`}
          >
            <rect fill="#ffffff" height={PDF_PAGE_HEIGHT} width={PDF_PAGE_WIDTH} x="0" y="0" />
            {layout.rules.filter((rule) => rule.page === page).map((rule, index) => (
              <line
                key={`rule-${page}-${index}`}
                stroke="#111111"
                strokeWidth="0.5"
                x1={rule.x1}
                x2={rule.x2}
                y1={PDF_PAGE_HEIGHT - rule.y}
                y2={PDF_PAGE_HEIGHT - rule.y}
              />
            ))}
            {layout.dots.filter((dot) => dot.page === page).map((dot, index) => (
              <circle
                cx={dot.x}
                cy={PDF_PAGE_HEIGHT - dot.y}
                fill="#111111"
                key={`dot-${page}-${index}`}
                r={dot.radius}
              />
            ))}
            {layout.lines.filter((line) => line.page === page).map((line, index) => (
              <text
                dominantBaseline="alphabetic"
                fill="#111111"
                fontFamily="CalibriPDF, Calibri, Segoe UI, Arial, sans-serif"
                fontSize={line.size}
                fontStyle={line.font === "italic" ? "italic" : "normal"}
                fontWeight={line.font === "bold" ? 700 : 400}
                key={`${page}-${line.text}-${index}`}
                textAnchor={line.align === "end" ? "end" : "start"}
                x={line.x}
                y={PDF_PAGE_HEIGHT - line.y}
              >
                {line.text}
              </text>
            ))}
          </svg>
        </article>
      ))}
    </div>
  );
}

type IconName =
  | "arrows"
  | "briefcase"
  | "check"
  | "chevronDown"
  | "chevronLeft"
  | "chevronRight"
  | "clipboard"
  | "cloud"
  | "code"
  | "copy"
  | "document"
  | "docx"
  | "education"
  | "expand"
  | "folder"
  | "more"
  | "pdf"
  | "plus"
  | "sheet"
  | "shield"
  | "spark"
  | "trash"
  | "upload"
  | "user";

function Icon({ name }: { name: IconName }) {
  const common = {
    fill: "none",
    stroke: "currentColor",
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    strokeWidth: 1.9,
  };
  return (
    <svg aria-hidden="true" className="icon" viewBox="0 0 24 24">
      {name === "document" && (
        <>
          <path {...common} d="M7 3h7l4 4v14H7z" />
          <path {...common} d="M14 3v5h5M9 12h6M9 16h6" />
        </>
      )}
      {name === "folder" && <path {...common} d="M3 7h7l2 2h9v10H3z" />}
      {name === "upload" && (
        <>
          <path {...common} d="M12 16V4M8 8l4-4 4 4M5 16v4h14v-4" />
        </>
      )}
      {name === "pdf" && (
        <>
          <path {...common} d="M7 3h7l4 4v14H7zM14 3v5h5" />
          <path {...common} d="M9 15h6" />
        </>
      )}
      {name === "docx" && (
        <>
          <path {...common} d="M6 4h12v16H6z" />
          <path {...common} d="M9 8h6M9 12h6M9 16h4" />
        </>
      )}
      {name === "check" && <path {...common} d="M5 12l4 4L19 6" />}
      {name === "chevronDown" && <path {...common} d="M7 10l5 5 5-5" />}
      {name === "chevronLeft" && <path {...common} d="M15 6l-6 6 6 6" />}
      {name === "chevronRight" && <path {...common} d="M9 6l6 6-6 6" />}
      {name === "clipboard" && (
        <>
          <path {...common} d="M8 5h8v3H8z" />
          <path {...common} d="M6 7h12v14H6z" />
        </>
      )}
      {name === "spark" && <path {...common} d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" />}
      {name === "cloud" && <path {...common} d="M7 18h10a4 4 0 0 0 0-8 6 6 0 0 0-11.3 2A3 3 0 0 0 7 18z" />}
      {name === "code" && <path {...common} d="M9 18l-5-6 5-6M15 6l5 6-5 6" />}
      {name === "copy" && (
        <>
          <rect {...common} x="8" y="8" width="10" height="10" rx="2" />
          <path {...common} d="M6 14H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v1" />
        </>
      )}
      {name === "education" && <path {...common} d="M3 9l9-5 9 5-9 5zM7 12v5c3 2 7 2 10 0v-5" />}
      {name === "expand" && <path {...common} d="M8 3H3v5M16 3h5v5M3 16v5h5M21 16v5h-5" />}
      {name === "more" && (
        <>
          <circle cx="12" cy="5" r="1.4" fill="currentColor" />
          <circle cx="12" cy="12" r="1.4" fill="currentColor" />
          <circle cx="12" cy="19" r="1.4" fill="currentColor" />
        </>
      )}
      {name === "plus" && <path {...common} d="M12 5v14M5 12h14" />}
      {name === "sheet" && (
        <>
          <rect {...common} x="4" y="4" width="16" height="16" rx="2" />
          <path {...common} d="M4 10h16M10 4v16" />
        </>
      )}
      {name === "shield" && <path {...common} d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM8 12l3 3 5-6" />}
      {name === "trash" && <path {...common} d="M4 7h16M10 11v6M14 11v6M6 7l1 14h10l1-14M9 7V4h6v3" />}
      {name === "user" && (
        <>
          <circle {...common} cx="12" cy="8" r="4" />
          <path {...common} d="M4 21c1.5-4 14.5-4 16 0" />
        </>
      )}
      {name === "briefcase" && (
        <>
          <path {...common} d="M4 8h16v11H4zM9 8V5h6v3" />
          <path {...common} d="M4 13h16" />
        </>
      )}
      {name === "arrows" && <path {...common} d="M8 7h11M15 3l4 4-4 4M16 17H5M9 13l-4 4 4 4" />}
    </svg>
  );
}

function RailGroup({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="rail-group">
      <div className="rail-group-head">
        <h2>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function RailButton({
  active,
  icon,
  label,
  onClick,
}: {
  active: boolean;
  icon: IconName;
  label: string;
  onClick: () => void;
}) {
  return (
    <button className={active ? "rail-button active" : "rail-button"} onClick={onClick} aria-current={active ? "page" : undefined}>
      <Icon name={icon} />
      <span>{label}</span>
    </button>
  );
}

function DocumentHealth({ health, compact = false }: { health: ResumeHealth; compact?: boolean }) {
  const sectionLabels: Record<keyof ResumeHealth["sectionWordCounts"], string> = {
    header: "Header",
    summary: "Summary",
    experience: "Experience",
    projects: "Projects",
    education: "Education",
    skills: "Skills",
  };
  const issueCount = health.issues.length;
  return (
    <section className={`document-health side-card${compact ? " compact" : ""}`} aria-labelledby={compact ? "health-inline-title" : "health-side-title"}>
      <div className="document-health-head">
        <div><span className="eyebrow">Document health</span><h2 id={compact ? "health-inline-title" : "health-side-title"}>One-page readiness</h2></div>
        <span className={`health-verdict ${health.fitsOnePage ? "ready" : "warning"}`}>{health.fitsOnePage ? "Fits one page" : `${health.pdf.pageCount} pages`}</span>
      </div>
      <div className="health-metrics">
        <div><span>PDF text</span><strong>{health.fontSize.toFixed(1)}pt</strong></div>
        <div><span>Density</span><strong>{health.density}</strong></div>
        <div><span>Words</span><strong>{health.totalWords}</strong></div>
      </div>
      {issueCount > 0 ? (
        <ul className="health-issues">
          {health.issues.map((issue) => <li className={`health-issue ${issue.severity}`} key={issue.code}><Icon name={issue.severity === "error" ? "shield" : "check"} /><span>{issue.message}</span></li>)}
        </ul>
      ) : (
        <p className="health-clear"><Icon name="check" /> No document issues found.</p>
      )}
      {!compact && (
        <>
          <div className="section-density">
            <h3>Section word count</h3>
            {Object.entries(health.sectionWordCounts).map(([section, count]) => (
              <div key={section}><span>{sectionLabels[section as keyof typeof sectionLabels]}{health.mostVerboseSection === section ? " · most content" : ""}</span><strong>{count}</strong></div>
            ))}
          </div>
          <p className="docx-note">DOCX export remains available, but pagination can differ in Word.</p>
        </>
      )}
    </section>
  );
}

function sectionKeyFromTitle(title: string) {
  const lower = title.toLowerCase();
  if (lower.includes("experience")) return "experience";
  if (lower.includes("project")) return "projects";
  return lower.replace(/[^a-z0-9]+/g, "-");
}

function SkillLine({ label, value }: { label: string; value: string }) {
  return (
    <p className="skill-line">
      <strong>{label}:</strong>
      <span>{value}</span>
    </p>
  );
}

function ResumeSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="resume-section">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

function ResumeEntry({ item }: { item: ResumeItem }) {
  return (
    <div className="resume-entry">
      <div className="entry-topline">
        <strong>{item.organization}</strong>
        <span>{item.location}</span>
      </div>
      <div className="entry-detail-line">
        <em>{item.role}</em>
        <span>{[item.start, item.end].filter(Boolean).join(" - ")}</span>
      </div>
      {item.impact && <p className="impact-line">{item.impact}</p>}
      <ul>
        {item.bullets
          .filter((bullet) => bullet.trim())
          .map((bullet, index) => (
            <li key={`${item.id}-preview-${index}`}>{bullet}</li>
          ))}
      </ul>
    </div>
  );
}

function labelize(value: string) {
  return value.replace(/([A-Z])/g, " $1").replace(/^./, (letter) => letter.toUpperCase());
}

function parseCommaList(value: string) {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function splitLines(value: string) {
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function countWords(value: string) {
  return value.trim().split(/\s+/).filter(Boolean).length;
}

function hasResumeItemContent(item: ResumeItem) {
  return Boolean(
    item.organization.trim() ||
      item.role.trim() ||
      item.location.trim() ||
      item.impact.trim() ||
      item.originalDescription.trim() ||
      item.bullets.some((bullet) => bullet.trim()),
  );
}

function buildAiPrompt({
  version,
  targetRole,
  applicationCompany,
  jobDescription,
  performanceReview,
}: {
  version: ResumeVersion;
  targetRole: string;
  applicationCompany: string;
  jobDescription: string;
  performanceReview: string;
}) {
  const data = normalizeResumeData(version.data);
  const resumePayload = {
    versionName: version.name,
    profileName: version.profileName,
    targetRole: targetRole || version.targetRole,
    applicationCompany: applicationCompany || version.applicationCompany || "",
    contact: data.contact,
    summary: data.summary,
    hardSkills: data.hardSkills,
    softSkills: data.softSkills,
    languages: data.languages,
    experience: data.experience.map(serializableResumeItem),
    projects: data.projects.map(serializableResumeItem),
    education: data.education,
  };

  return `# Resume Tailoring Skill Prompt

You are an expert ATS resume editor running a resume-tailoring skill. Your main job is to judge the CV against the target role and company, identify gaps, ask for missing evidence, and only generate the final import-ready resume JSON after the human explicitly approves generation.

## Target Application
- Role: ${targetRole || version.targetRole || "Not specified"}
- Company: ${applicationCompany || version.applicationCompany || "Not specified"}

## Job Description
${jobDescription.trim() || "[Paste job description here]"}

## Historical Performance Review / Evidence
${performanceReview.trim() || "[Paste historical performance reviews, manager feedback, KPI notes, awards, wins, or promotion evidence here]"}

## Current Resume Version
\`\`\`json
${JSON.stringify(resumePayload, null, 2)}
\`\`\`

## Skill Workflow
- Start in planning mode. Do not generate the final JSON on the first response unless the user explicitly says "generate", "final", "可以 generate", or "可以生成".
- In planning mode, judge the CV against the JD and return:
  - Fit verdict: high / medium / low.
  - Matched evidence: JD requirements that are already supported by the resume.
  - Gap analysis: missing or weak evidence that may hurt ATS/recruiter fit.
  - Suggested positioning: which summary, skills, experience bullets, and projects should change.
  - Human questions: concise questions that would improve the final resume, especially missing metrics, tools, scope, stakeholders, and outcomes.
- Keep iterating with the human. Use new answers as additional evidence, but never invent unsupported facts.
- Only when the human says the equivalent of "okay, generate" should you produce the final answer.
- The final answer must be the clean resume JSON schema below and nothing else. It must be directly importable into my resume editor.

## Guardrails
- Keep everything truthful and based only on the provided resume evidence.
- Use the historical performance review as supporting evidence for stronger impact bullets when it is relevant.
- Prioritize ATS clarity, direct business impact, and keywords from the job description.
- Do not invent employers, degrees, dates, metrics, certifications, or tools.
- If a stronger metric is needed but missing, ask the human first or keep the bullet conservative.
- Make the result copy-ready for my resume editor.
- Planning responses can be concise markdown.
- Final generation response must be JSON only. Do not wrap it in markdown. Do not add commentary before or after the JSON.
- Final JSON must use the same clean backup/import format as the resume editor.

## Required JSON Output
\`\`\`json
{
  "versionName": "Targeted resume version name",
  "profileName": "${version.profileName}",
  "targetRole": "${targetRole || version.targetRole || ""}",
  "applicationCompany": "${applicationCompany || version.applicationCompany || ""}",
  "contact": {
    "fullName": "Full name",
    "headline": "Targeted headline",
    "location": "Location, or empty string if not provided",
    "email": "Email",
    "phone": "Phone",
    "links": "Links, or empty string if not provided"
  },
  "summary": "2-3 sentence tailored summary, copy-ready.",
  "experience": [
    {
      "organization": "Company / Organization",
      "role": "Role title",
      "location": "City, Country",
      "start": "MMM YYYY",
      "end": "MMM YYYY or Present",
      "keywords": "Comma-separated keywords",
      "impact": "One concise impact sentence, or empty string.",
      "bullets": [
        "Copy-ready bullet 1",
        "Copy-ready bullet 2",
        "Copy-ready bullet 3"
      ]
    }
  ],
  "projects": [
    {
      "organization": "Project name",
      "role": "Project role",
      "location": "Context or platform",
      "start": "MMM YYYY",
      "end": "MMM YYYY",
      "keywords": "Comma-separated keywords",
      "impact": "One concise impact sentence, or empty string.",
      "bullets": [
        "Copy-ready bullet 1",
        "Copy-ready bullet 2"
      ]
    }
  ],
  "education": [
    {
      "school": "School / University",
      "degree": "Degree / Certification",
      "location": "City, Country",
      "start": "MMM YYYY",
      "end": "MMM YYYY",
      "details": [
        "Cumulative GPA: value.",
        "Relevant coursework: course 1, course 2."
      ]
    }
  ],
  "skills": {
    "hardSkills": [
      "skill"
    ],
    "softSkills": [
      "skill"
    ],
    "languages": [
      "language"
    ]
  }
}
\`\`\``;
}

function serializableResumeItem(item: ResumeItem) {
  return {
    organization: item.organization,
    role: item.role,
    location: item.location,
    start: item.start,
    end: item.end,
    keywords: item.keywords,
    impact: item.impact,
    originalDescription: item.originalDescription,
    bullets: item.bullets.filter((bullet) => bullet.trim()),
  };
}

function buildResumeCsv(version: ResumeVersion) {
  const data = normalizeResumeData(version.data);
  const rows = [
    [
      "version_name",
      "target_role",
      "application_company",
      "section",
      "item_title",
      "role_or_detail",
      "date_range",
      "location",
      "keywords",
      "bullets_or_content",
    ],
    [
      version.name,
      version.targetRole,
      version.applicationCompany ?? "",
      "summary",
      data.contact.fullName,
      data.contact.headline,
      "",
      data.contact.location,
      "",
      data.summary,
    ],
    [
      version.name,
      version.targetRole,
      version.applicationCompany ?? "",
      "skills",
      "Hard skills",
      "",
      "",
      "",
      "",
      data.hardSkills.join(", "),
    ],
    [
      version.name,
      version.targetRole,
      version.applicationCompany ?? "",
      "skills",
      "Soft skills",
      "",
      "",
      "",
      "",
      data.softSkills.join(", "),
    ],
    [
      version.name,
      version.targetRole,
      version.applicationCompany ?? "",
      "skills",
      "Languages",
      "",
      "",
      "",
      "",
      data.languages.join(", "),
    ],
    ...data.experience.map((item) => csvResumeItem(version, "experience", item)),
    ...data.projects.map((item) => csvResumeItem(version, "projects", item)),
    ...data.education.map((item) => [
      version.name,
      version.targetRole,
      version.applicationCompany ?? "",
      "education",
      item.school,
      item.degree,
      [item.start, item.end].filter(Boolean).join(" - "),
      item.location,
      "",
      item.details,
    ]),
  ];

  return `\ufeff${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
}

function csvResumeItem(version: ResumeVersion, section: string, item: ResumeItem) {
  return [
    version.name,
    version.targetRole,
    version.applicationCompany ?? "",
    section,
    item.organization,
    item.role,
    [item.start, item.end].filter(Boolean).join(" - "),
    item.location,
    item.keywords,
    [...item.bullets.filter((bullet) => bullet.trim()), item.impact].filter(Boolean).join("\n"),
  ];
}

function csvCell(value: string) {
  return `"${value.replace(/"/g, '""')}"`;
}

type ImportedResume = {
  profileName?: string;
  targetRole?: string;
  applicationCompany?: string;
  applicationBrief?: ApplicationBrief;
  name?: string;
  data: ResumeData;
};

function parseImportedFile(text: string, fileName: string): ImportedResume | null {
  if (fileName.toLowerCase().endsWith(".csv")) return parseImportedCsv(text);
  try {
    return parseImportedJson(JSON.parse(text));
  } catch {
    return parseImportedCsv(text);
  }
}

function parseImportedJson(value: unknown): ImportedResume | null {
  if (!isRecord(value)) return null;

  if (isResumeData(value.data)) {
    return {
      profileName: asString(value.profileName),
      targetRole: asString(value.targetRole),
      applicationCompany: asString(value.applicationCompany),
      applicationBrief: normalizeApplicationBrief(value.applicationBrief),
      name: asString(value.name),
      data: normalizeResumeData(value.data),
    };
  }

  if (isResumeData(value)) {
    const metadata = value as ResumeData & Record<string, unknown>;
    return {
      profileName: asString(metadata.profileName),
      targetRole: asString(metadata.targetRole),
      applicationCompany: asString(metadata.applicationCompany),
      applicationBrief: normalizeApplicationBrief(metadata.applicationBrief),
      name: asString(metadata.versionName) || asString(metadata.name),
      data: normalizeResumeData(value),
    };
  }

  const contact = isRecord(value.contact) ? value.contact : null;
  const skills = isRecord(value.skills) ? value.skills : null;
  if (!contact || typeof value.summary !== "string") return null;

  return {
    profileName: asString(value.profileName),
    targetRole: asString(value.targetRole),
    applicationCompany: asString(value.applicationCompany),
    applicationBrief: normalizeApplicationBrief(value.applicationBrief),
    name: asString(value.versionName) || asString(value.name),
    data: normalizeResumeData({
      contact: {
        fullName: asString(contact.fullName),
        headline: asString(contact.headline),
        location: asString(contact.location),
        email: asString(contact.email),
        phone: asString(contact.phone),
        links: asString(contact.links),
      },
      summary: value.summary,
      hardSkills: parseStringList(skills?.hardSkills),
      softSkills: parseStringList(skills?.softSkills),
      languages: parseStringList(skills?.languages),
      experience: parseResumeItems(value.experience),
      projects: parseResumeItems(value.projects),
      education: parseEducationItems(value.education),
    }),
  };
}

function parseImportedCsv(text: string): ImportedResume | null {
  const rows = parseCsv(text.replace(/^\ufeff/, ""));
  if (rows.length < 2) return null;

  const header = rows[0].map((cell) => cell.trim());
  const index = (name: string) => header.indexOf(name);
  const required = [
    "version_name",
    "target_role",
    "application_company",
    "section",
    "item_title",
    "role_or_detail",
    "date_range",
    "location",
    "keywords",
    "bullets_or_content",
  ];
  if (required.some((name) => index(name) === -1)) return null;

  const data: ResumeData = {
    contact: {
      fullName: "",
      headline: "",
      location: "",
      email: "",
      phone: "",
      links: "",
    },
    summary: "",
    hardSkills: [],
    softSkills: [],
    languages: [],
    experience: [],
    projects: [],
    education: [],
  };

  let versionName = "";
  let targetRole = "";
  let applicationCompany = "";

  for (const row of rows.slice(1)) {
    const cell = (name: string) => row[index(name)] ?? "";
    const section = cell("section").trim().toLowerCase();
    versionName ||= cell("version_name");
    targetRole ||= cell("target_role");
    applicationCompany ||= cell("application_company");

    if (section === "summary") {
      data.contact.fullName = cell("item_title");
      data.contact.headline = cell("role_or_detail");
      data.contact.location = cell("location");
      data.summary = cell("bullets_or_content");
      continue;
    }

    if (section === "skills") {
      const title = cell("item_title").trim().toLowerCase();
      const skills = parseStringList(cell("bullets_or_content"));
      if (title.includes("hard")) data.hardSkills = skills;
      if (title.includes("soft")) data.softSkills = skills;
      if (title.includes("language")) data.languages = skills;
      continue;
    }

    if (section === "education") {
      const [start, end] = splitDateRange(cell("date_range"));
      data.education.push({
        id: makeId("edu"),
        school: cell("item_title"),
        degree: cell("role_or_detail"),
        location: cell("location"),
        start,
        end,
        details: cell("bullets_or_content"),
      });
      continue;
    }

    if (section === "experience" || section === "projects") {
      const [start, end] = splitDateRange(cell("date_range"));
      const contentLines = splitLines(cell("bullets_or_content"));
      const item: ResumeItem = {
        id: makeId("item"),
        organization: cell("item_title"),
        role: cell("role_or_detail"),
        location: cell("location"),
        start,
        end,
        keywords: cell("keywords"),
        impact: "",
        originalDescription: "",
        bullets: contentLines,
      };
      if (section === "experience") data.experience.push(item);
      else data.projects.push(item);
    }
  }

  if (!data.contact.fullName && !data.summary && data.experience.length === 0) return null;

  return {
    profileName: "Imported",
    targetRole,
    applicationCompany,
    name: versionName,
    data: normalizeResumeData(data),
  };
}

function parseCsv(text: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const next = text[index + 1];

    if (char === '"') {
      if (inQuotes && next === '"') {
        cell += '"';
        index += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (char === "," && !inQuotes) {
      row.push(cell);
      cell = "";
      continue;
    }

    if ((char === "\n" || char === "\r") && !inQuotes) {
      if (char === "\r" && next === "\n") index += 1;
      row.push(cell);
      if (row.some((value) => value.trim())) rows.push(row);
      row = [];
      cell = "";
      continue;
    }

    cell += char;
  }

  row.push(cell);
  if (row.some((value) => value.trim())) rows.push(row);
  return rows;
}

function splitDateRange(value: string): [string, string] {
  const [start = "", ...rest] = value.split(" - ");
  return [start, rest.join(" - ")];
}

function isResumeData(value: unknown): value is ResumeData {
  return (
    isRecord(value) &&
    isRecord(value.contact) &&
    typeof value.summary === "string" &&
    Array.isArray(value.hardSkills) &&
    Array.isArray(value.softSkills) &&
    Array.isArray(value.experience) &&
    Array.isArray(value.projects) &&
    Array.isArray(value.education)
  );
}

function parseResumeItems(value: unknown): ResumeItem[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isRecord).map((item) => ({
    id: asString(item.id) || makeId("item"),
    organization: asString(item.organization),
    role: asString(item.role),
    location: asString(item.location),
    start: asString(item.start),
    end: asString(item.end),
    keywords: asString(item.keywords),
    impact: asString(item.impact),
    originalDescription: asString(item.originalDescription),
    bullets: parseStringList(item.bullets),
  }));
}

function parseEducationItems(value: unknown): EducationItem[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isRecord).map((item) => ({
    id: asString(item.id) || makeId("edu"),
    school: asString(item.school),
    degree: asString(item.degree),
    location: asString(item.location),
    start: asString(item.start),
    end: asString(item.end),
    details: Array.isArray(item.details) ? parseStringList(item.details).join("\n") : asString(item.details),
  }));
}

function parseStringList(value: unknown) {
  if (Array.isArray(value)) return value.map((item) => String(item).trim()).filter(Boolean);
  if (typeof value === "string") return parseCommaList(value);
  return [];
}

function asString(value: unknown) {
  return typeof value === "string" ? value : "";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function move<T>(items: T[], from: number, to: number) {
  const next = [...items];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

function makeSeedVersions(): ResumeVersion[] {
  const seeds = [
    { profileName: "General", targetRole: "General", name: "General Base" },
    { profileName: "Sales CS", targetRole: "Sales / Customer Success", name: "Sales CS Base" },
    { profileName: "Product Ops", targetRole: "Product / Operations", name: "Product Ops Base" },
    { profileName: "Tech AI Builder", targetRole: "Tech / AI Builder", name: "Tech AI Builder Base" },
  ];

  const now = timestamp();
  return seeds.map((seed, index) => ({
    id: index + 1,
    profileId: index + 1,
    profileName: seed.profileName,
    targetRole: seed.targetRole,
    applicationCompany: "",
    applicationBrief: emptyApplicationBrief(),
    name: seed.name,
    data: cloneStarterResume(seed.targetRole),
    createdAt: now,
    updatedAt: now,
  }));
}

function toListItems(versions: ResumeVersion[]): ResumeListItem[] {
  return versions.map((version) => ({
    id: version.id,
    profileId: version.profileId,
    profileName: version.profileName,
    targetRole: version.targetRole,
    applicationCompany: version.applicationCompany ?? "",
    name: version.name,
    previewName: version.data.contact.fullName,
    createdAt: version.createdAt,
    updatedAt: version.updatedAt,
  }));
}

function timestamp() {
  return new Date().toISOString();
}
