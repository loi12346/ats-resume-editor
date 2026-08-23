import { NextResponse } from "next/server";

import { getCrmService } from "@/lib/crm/server";

export const dynamic = "force-dynamic";

/** GET /api/crm/target — the minimal Search Target display. */
export async function GET() {
  const service = getCrmService();
  return NextResponse.json({ target: service.getSearchTarget() });
}
