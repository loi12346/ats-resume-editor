import { ResumeEditor } from "@/components/ResumeEditor";

/**
 * Legacy landing experience. Kept reachable (non-primary) until Ticket 12
 * deletes it; the CRM at `/` is the new entry point.
 */
export default function LegacyPage() {
  return <ResumeEditor />;
}
