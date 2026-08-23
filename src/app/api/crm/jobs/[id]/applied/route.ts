import { NextResponse } from "next/server";

import { getCrmService } from "@/lib/crm/server";

export const dynamic = "force-dynamic";

/** POST /api/crm/jobs/[id]/applied — explicit user action recording Applied + timestamp. */
export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  const service = getCrmService();
  const { id } = await context.params;
  try {
    const job = service.markApplied(Number(id));
    return NextResponse.json({ job });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Applied failed" },
      { status: 500 },
    );
  }
}
