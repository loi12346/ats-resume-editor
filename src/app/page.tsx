"use client";

import { useCallback, useEffect, useState } from "react";

import type { Job, SearchTarget } from "@/lib/crm/types";

type JobDetail = {
  job: Job;
  applicationResume: {
    id: number;
    jobId: number;
    resumeData: {
      contact: { fullName: string };
      summary: string;
      experience: Array<{ organization: string; role: string }>;
    };
    generatedBy: string;
    createdAt: string;
  } | null;
  artifact: { fileName: string; byteSize: number; createdAt: string } | null;
};

const STAGE_ORDER = ["New", "Interested", "Ready", "Applied"];

function StageBadge({ stage }: { stage: Job["stage"] }) {
  const reached = STAGE_ORDER.indexOf(stage) >= 0;
  return (
    <span
      data-stage={stage}
      style={{
        padding: "2px 8px",
        borderRadius: 999,
        fontSize: 12,
        fontWeight: 600,
        background:
          stage === "Applied"
            ? "#dcfce7"
            : stage === "Ready"
              ? "#dbeafe"
              : stage === "Interested"
                ? "#fef9c3"
                : stage === "New"
                  ? "#f1f5f9"
                  : "#fee2e2",
        color: "#0f172a",
      }}
    >
      {stage}
      {!reached ? "" : ""}
    </span>
  );
}

export default function CrmPage() {
  const [target, setTarget] = useState<SearchTarget | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [refillMessage, setRefillMessage] = useState<string | null>(null);
  const [busyJobId, setBusyJobId] = useState<number | null>(null);
  const [detail, setDetail] = useState<JobDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadTarget = useCallback(async () => {
    const response = await fetch("/api/crm/target");
    const body = await response.json();
    setTarget(body.target);
  }, []);

  const loadJobs = useCallback(async () => {
    const response = await fetch("/api/crm/jobs");
    const body = await response.json();
    setJobs(body.jobs);
  }, []);

  useEffect(() => {
    loadTarget();
    loadJobs();
  }, [loadTarget, loadJobs]);

  async function refill() {
    setError(null);
    const response = await fetch("/api/crm/refill", { method: "POST" });
    const body = await response.json();
    if (!response.ok) {
      setError(body.error ?? "Refill failed");
      return;
    }
    setJobs(body.jobs);
    const { refill: result } = body;
    setRefillMessage(
      result.exhausted
        ? "No new jobs available — source exhausted."
        : `Fetched ${result.fetched} job (${result.created} new, ${result.updated} updated).`,
    );
  }

  async function openDetail(jobId: number) {
    setError(null);
    // Viewing a Job never changes its status — read-only fetch.
    const response = await fetch(`/api/crm/jobs/${jobId}`);
    const body = await response.json();
    if (response.ok) setDetail(body);
  }

  async function markInterested(jobId: number) {
    setError(null);
    setBusyJobId(jobId);
    try {
      const response = await fetch(`/api/crm/jobs/${jobId}/interested`, { method: "POST" });
      const body = await response.json();
      if (!response.ok) {
        setError(body.error ?? "Interested flow failed");
      }
      if (body.detail?.job) setDetail(body.detail);
      else if (response.ok) await openDetail(jobId);
      await loadJobs();
    } finally {
      setBusyJobId(null);
    }
  }

  async function markApplied(jobId: number) {
    setError(null);
    const response = await fetch(`/api/crm/jobs/${jobId}/applied`, { method: "POST" });
    const body = await response.json();
    if (!response.ok) {
      setError(body.error ?? "Could not record Applied");
      return;
    }
    setJobs((previous) => previous.map((j) => (j.id === jobId ? body.job : j)));
    if (detail?.job.id === jobId) openDetail(jobId);
  }

  return (
    <main style={{ maxWidth: 1080, margin: "0 auto", padding: 24, fontFamily: "system-ui" }}>
      <header style={{ display: "flex", alignItems: "baseline", gap: 16 }}>
        <h1 style={{ fontSize: 22, margin: 0 }}>Local Job CRM</h1>
        <span style={{ color: "#64748b", fontSize: 13 }}>SQLite is the only system of record</span>
      </header>

      <section
        aria-label="Search Target"
        data-testid="search-target"
        style={{
          marginTop: 16,
          padding: 12,
          border: "1px solid #e2e8f0",
          borderRadius: 8,
          display: "flex",
          alignItems: "center",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <strong>Search Target</strong>
        <span data-testid="target-keyword">{target?.keyword ?? "…"}</span>
        <span style={{ color: "#475569" }}>@</span>
        <span data-testid="target-location">{target?.location ?? "…"}</span>
        <button
          type="button"
          onClick={refill}
          data-testid="refill-button"
          style={{ marginLeft: "auto", padding: "6px 14px", cursor: "pointer" }}
        >
          Refill
        </button>
        {refillMessage && (
          <span role="status" data-testid="refill-status" style={{ color: "#334155", fontSize: 13 }}>
            {refillMessage}
          </span>
        )}
      </section>

      {error && (
        <p role="alert" style={{ color: "#b91c1c" }}>
          {error}
        </p>
      )}

      <table
        data-testid="jobs-table"
        style={{ width: "100%", borderCollapse: "collapse", marginTop: 20, fontSize: 14 }}
      >
        <thead>
          <tr style={{ textAlign: "left", borderBottom: "2px solid #cbd5e1" }}>
            <th style={cell}>Score</th>
            <th style={cell}>Title</th>
            <th style={cell}>Company</th>
            <th style={cell}>Location</th>
            <th style={cell}>Stage</th>
            <th style={cell}>Actions</th>
          </tr>
        </thead>
        <tbody>
          {jobs.length === 0 ? (
            <tr>
              <td style={{ ...cell, color: "#94a3b8" }} colSpan={6}>
                No jobs yet — press Refill.
              </td>
            </tr>
          ) : (
            jobs.map((job) => (
              <tr key={job.id} data-testid={`job-row-${job.id}`} style={{ borderBottom: "1px solid #e2e8f0" }}>
                <td style={cell} data-testid={`job-score-${job.id}`}>
                  <strong>{job.scoreTotal}</strong>
                  <ScoreBreakdown components={job.scoreComponents} />
                </td>
                <td style={cell}>
                  <button
                    type="button"
                    onClick={() => openDetail(job.id)}
                    style={{
                      background: "none",
                      border: "none",
                      color: "#2563eb",
                      cursor: "pointer",
                      padding: 0,
                      textDecoration: "underline",
                      font: "inherit",
                    }}
                  >
                    {job.title}
                  </button>
                  {/* Status-neutral link: opening LinkedIn never changes CRM state. */}
                  <a
                    href={job.sourceUrl}
                    target="_blank"
                    rel="noreferrer noopener"
                    data-testid={`job-open-url-${job.id}`}
                    style={{ marginLeft: 8, fontSize: 12 }}
                  >
                    Open URL ↗
                  </a>
                </td>
                <td style={cell}>{job.company}</td>
                <td style={cell}>{job.location}</td>
                <td style={cell} data-testid={`job-stage-${job.id}`}>
                  <StageBadge stage={job.stage} />
                  {job.appliedAt && (
                    <div style={{ fontSize: 11, color: "#64748b" }} data-testid={`job-applied-at-${job.id}`}>
                      {new Date(job.appliedAt).toLocaleString()}
                    </div>
                  )}
                </td>
                <td style={cell}>
                  {job.stage === "New" && (
                    <button
                      type="button"
                      disabled={busyJobId === job.id}
                      onClick={() => markInterested(job.id)}
                      data-testid={`job-interested-${job.id}`}
                    >
                      {busyJobId === job.id ? "Working…" : "Interested"}
                    </button>
                  )}
                  {job.stage === "Ready" && (
                    <>
                      <a
                        href={`/api/crm/jobs/${job.id}/artifact`}
                        target="_blank"
                        rel="noreferrer noopener"
                        data-testid={`job-pdf-${job.id}`}
                      >
                        PDF ↗
                      </a>{" "}
                      <button
                        type="button"
                        onClick={() => markApplied(job.id)}
                        data-testid={`job-applied-${job.id}`}
                      >
                        Mark Applied
                      </button>
                    </>
                  )}
                  {(job.stage === "Interested" || job.stage === "Applied") && (
                    <span style={{ color: "#94a3b8", fontSize: 12 }}>
                      {job.stage === "Interested" ? "processing…" : "done"}
                    </span>
                  )}
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>

      {detail && (
        <aside
          aria-label="Job detail"
          data-testid="job-detail"
          style={{
            position: "fixed",
            right: 24,
            bottom: 24,
            width: 380,
            maxHeight: "70vh",
            overflowY: "auto",
            background: "white",
            border: "1px solid #cbd5e1",
            borderRadius: 10,
            boxShadow: "0 10px 30px rgba(0,0,0,0.15)",
            padding: 16,
          }}
        >
          <button
            type="button"
            onClick={() => setDetail(null)}
            aria-label="Close detail"
            style={{ float: "right", cursor: "pointer" }}
          >
            ✕
          </button>
          <h2 style={{ margin: "0 40px 8px 0", fontSize: 17 }}>{detail.job.title}</h2>
          <p style={{ margin: "0 0 6px", color: "#475569" }}>
            {detail.job.company} · {detail.job.location}
          </p>
          <p style={{ margin: "0 0 10px", fontSize: 13 }}>
            Stage: <StageBadge stage={detail.job.stage} />
          </p>
          {detail.job.appliedAt && (
            <p style={{ fontSize: 13, margin: "0 0 10px" }} data-testid="detail-applied-at">
              Applied at: {new Date(detail.job.appliedAt).toLocaleString()}
            </p>
          )}
          {detail.applicationResume && (
            <div style={{ marginBottom: 10 }}>
              <h3 style={{ fontSize: 14, margin: "0 0 4px" }}>
                Application Resume{" "}
                <span style={{ color: "#64748b", fontWeight: 400 }}>
                  ({detail.applicationResume.generatedBy})
                </span>
              </h3>
              <p style={{ fontSize: 13, margin: "0 0 4px" }} data-testid="detail-resume-name">
                {detail.applicationResume.resumeData.contact.fullName}
              </p>
              <p style={{ fontSize: 12, color: "#475569", margin: 0 }}>
                {detail.applicationResume.resumeData.summary.slice(0, 180)}…
              </p>
            </div>
          )}
          {detail.artifact && (
            <p style={{ fontSize: 13, margin: "0 0 10px" }} data-testid="detail-artifact">
              Artifact:{" "}
              <a href={`/api/crm/jobs/${detail.job.id}/artifact`} target="_blank" rel="noreferrer">
                {detail.artifact.fileName}
              </a>{" "}
              ({Math.round(detail.artifact.byteSize / 1024)} KB)
            </p>
          )}
          {detail.job.stage === "Ready" && (
            <button type="button" onClick={() => markApplied(detail.job.id)}>
              Mark Applied
            </button>
          )}
        </aside>
      )}

      <footer style={{ marginTop: 32, fontSize: 12, color: "#94a3b8" }}>
        Legacy editor kept at <a href="/legacy">/legacy</a> until Ticket 12 removes it.
      </footer>
    </main>
  );
}

function ScoreBreakdown({ components }: { components: Job["scoreComponents"] }) {
  return (
    <ul
      data-testid="score-breakdown"
      style={{ listStyle: "none", margin: "4px 0 0", padding: 0, fontSize: 11, color: "#475569" }}
    >
      {components.map((component) => (
        <li key={component.key}>
          {component.label}: {component.points}/{component.maxPoints} — {component.reason}
        </li>
      ))}
    </ul>
  );
}

const cell: React.CSSProperties = {
  padding: "8px 10px",
  verticalAlign: "top",
};
