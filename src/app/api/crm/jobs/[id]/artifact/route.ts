import { NextResponse } from "next/server";

import { getCrmService } from "@/lib/crm/server";

export const dynamic = "force-dynamic";

/**
 * GET /api/crm/jobs/[id]/artifact — streams the stored PDF artifact for
 * preview/download. Availability proves the render actually happened.
 */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const service = getCrmService();
  const { id } = await context.params;
  try {
    const { bytes, artifact } = await service.readArtifactBytes(Number(id));
    return new NextResponse(new Uint8Array(bytes), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Length": String(bytes.byteLength),
        "Content-Disposition": `inline; filename="${artifact.fileName}"`,
      },
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Artifact unavailable" },
      { status: 404 },
    );
  }
}
