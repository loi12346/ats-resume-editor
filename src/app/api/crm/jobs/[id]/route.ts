import { NextResponse } from "next/server";

import { getCrmService } from "@/lib/crm/server";

export const dynamic = "force-dynamic";

/** GET /api/crm/jobs/[id] — Job detail with Application Resume + artifact reference. */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const service = getCrmService();
  const { id } = await context.params;
  const jobId = Number(id);
  if (!Number.isInteger(jobId)) {
    return NextResponse.json({ error: `Invalid job id: ${id}` }, { status: 400 });
  }
  try {
    const detail = service.getJobDetail(jobId);
    if (!detail) {
      return NextResponse.json({ error: `Job ${id} not found` }, { status: 404 });
    }
    return NextResponse.json(detail);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Job detail failed" },
      { status: 500 },
    );
  }
}
