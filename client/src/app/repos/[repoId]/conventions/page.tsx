"use client";

import { useParams } from "next/navigation";
import { useActiveRepo } from "@/lib/repo-context";
import { ConventionsView } from "./_components/ConventionsView";

export default function ConventionsPage() {
  const { repoId } = useParams<{ repoId: string }>();
  const { activeRepo } = useActiveRepo();
  return (
    <ConventionsView
      repoId={repoId}
      repoName={activeRepo?.full_name}
      defaultBranch={activeRepo?.default_branch}
    />
  );
}
