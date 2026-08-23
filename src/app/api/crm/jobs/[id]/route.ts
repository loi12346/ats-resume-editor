import { NextResponse } from "next/server";

import { getCrmService } from "@/lib/crm/server";

export const dynamic = "force-dynamic";

/** GET /api/crm/jobs/[id] — Job detail with Application Resume + artifact reference. */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const service = getCrmService();
  const { id } = await context.params;
  const detail = service.getJobDetail(Number(id));
  if (!detail) {
    return NextResponse.json({ error: `Job ${id} not found` }, { status: 404 });
  }
  return NextResponse.json(detail);
}
