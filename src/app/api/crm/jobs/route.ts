import { NextResponse } from "next/server";

import { getCrmService } from "@/lib/crm/server";

export const dynamic = "force-dynamic";

/** GET /api/crm/jobs — the Jobs table source of truth. */
export async function GET() {
  const service = getCrmService();
  return NextResponse.json({ jobs: service.listJobs() });
}
