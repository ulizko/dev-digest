import React from "react";
import type { DiffTarget } from "@/components/diff-viewer";

export function useDiffTarget(tab: string, setTab: (tab: string) => void) {
  // A jump from the PR Brief lasts only while Files changed stays open, however it is left.
  const [target, setTarget] = React.useState<DiffTarget | null>(null);
  React.useEffect(() => {
    if (tab !== "diff") return;
    return () => setTarget(null);
  }, [tab]);
  const openFile = (next: DiffTarget) => {
    setTarget(next);
    setTab("diff");
  };
  return { target, openFile };
}
