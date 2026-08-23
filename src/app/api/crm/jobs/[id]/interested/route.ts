import { NextResponse } from "next/server";

import { getCrmService } from "@/lib/crm/server";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * POST /api/crm/jobs/[id]/interested — explicit decision. Runs the fake
 * JD/Tailoring path, persists the Application Resume, renders a REAL PDF,
 * and returns the Job (Ready only if rendering succeeded).
 */
export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  const service = getCrmService();
  const { id } = await context.params;
  try {
    const job = await service.markInterested(Number(id));
    return NextResponse.json({ job, detail: service.getJobDetail(job.id) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Interested flow failed";
    // The job may legitimately be in Interested state after a partial failure.
    const detail = service.getJobDetail(Number(id));
    return NextResponse.json({ error: message, detail }, { status: 500 });
  }
}
