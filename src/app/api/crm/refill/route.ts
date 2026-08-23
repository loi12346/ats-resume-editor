import { NextResponse } from "next/server";

import { getCrmService } from "@/lib/crm/server";

export const dynamic = "force-dynamic";

/**
 * POST /api/crm/refill — explicit user action. Requests job summaries from
 * the (fake) Browser Source and upserts them into SQLite.
 */
export async function POST() {
  const service = getCrmService();
  try {
    const result = service.refill();
    return NextResponse.json({ refill: result, jobs: service.listJobs() });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Refill failed" },
      { status: 400 },
    );
  }
}
