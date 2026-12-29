import { WorkspaceShell } from "@/components/WorkspaceShell";

/** The same site without an account. What a visitor does stays in their browser. */
export default function BrowsePage() {
  return <WorkspaceShell guest />;
}
