"use client";

import React from "react";
import { SectionLabel } from "@devdigest/ui";
import { IntentCard } from "./_components/IntentCard";
import { BlastRadius } from "./_components/BlastRadius";
import { PrBriefCard } from "./_components/PrBriefCard";
import type { DiffTarget } from "@/components/diff-viewer";
import { s } from "./styles";

interface OverviewTabProps {
  prBody: string | null | undefined;
  prId: string | null;
  repoId: string;
  repoFullName: string | null;
  headSha: string;
  onOpenFile: (target: DiffTarget) => void;
}

export function OverviewTab({ prBody, prId, repoId, repoFullName, headSha, onOpenFile }: OverviewTabProps) {
  return (
    <>
      <PrBriefCard
        prId={prId}
        headSha={headSha}
        intent={<IntentCard prId={prId} />}
        blast={<BlastRadius prId={prId} repoId={repoId} repoFullName={repoFullName} headSha={headSha} />}
        onOpenFile={onOpenFile}
      />
      {prBody && (
        <section>
          <SectionLabel icon="MessageSquare">Description</SectionLabel>
          <div style={s.descriptionBox}>{prBody}</div>
        </section>
      )}
    </>
  );
}
