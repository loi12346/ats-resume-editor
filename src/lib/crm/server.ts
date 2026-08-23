import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { FakeBrowserSource, FakeTailoringAgent } from "./adapters";
import { CrmService } from "./service";

/**
 * Process-wide CRM service for Next.js route handlers.
 *
 * Configuration via env vars (used by tests and local runs):
 * - `CRM_DATA_DIR`   — directory holding crm.sqlite3 (default `<cwd>/.crm-data`)
 * - `CRM_ARTIFACTS_DIR` — directory for generated PDFs (default `<dataDir>/artifacts`)
 *
 * In dev the module registry survives hot reloads; in production one instance
 * serves all requests. SQLite handles are reused across requests.
 */
declare global {
  // eslint-disable-next-line no-var
  var __crmService: CrmService | undefined;
}

function createCrmService(): CrmService {
  const dataDir = process.env.CRM_DATA_DIR ?? join(process.cwd(), ".crm-data");
  const artifactsDir =
    process.env.CRM_ARTIFACTS_DIR ?? join(dataDir, "artifacts");
  const fontsDir = process.env.CRM_FONTS_DIR ?? join(process.cwd(), "public");
  // SQLite does not create parent directories; the app owns its data layout.
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(artifactsDir, { recursive: true });
  return new CrmService({
    dataDir,
    artifactsDir,
    fontsDir,
    browserSource: new FakeBrowserSource(),
    tailoringAgent: new FakeTailoringAgent(),
  });
}

export function getCrmService(): CrmService {
  if (!globalThis.__crmService) {
    globalThis.__crmService = createCrmService();
  }
  return globalThis.__crmService;
}
