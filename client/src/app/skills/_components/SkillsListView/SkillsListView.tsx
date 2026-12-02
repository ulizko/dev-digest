"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { AppShell } from "../../../../components/app-shell";
import { useSkills, useUpdateSkill } from "../../../../lib/hooks/skills";
import { SkillCard } from "./_components/SkillCard";
import { SkillPreviewDrawer } from "./_components/SkillPreviewDrawer";
import { s } from "./styles";

export function SkillsListView() {
  const t = useTranslations("skills");
  const { data: skills, isLoading, isError, refetch } = useSkills();
  const update = useUpdateSkill();
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const selected = skills?.find((sk) => sk.id === selectedId);

  return (
    <AppShell crumb={[{ label: t("page.crumbLab") }, { label: t("page.crumbSkills") }]}>
      {selected && <SkillPreviewDrawer skill={selected} onClose={() => setSelectedId(null)} />}
      <div style={s.page}>
        <h1 style={s.h1}>{t("page.heading")}</h1>
        {isLoading && (
          <div style={s.grid} data-testid="skills-skeleton">
            <Skeleton height={120} />
            <Skeleton height={120} />
            <Skeleton height={120} />
          </div>
        )}
        {isError && <ErrorState body={t("page.loadError")} onRetry={() => refetch()} />}
        {skills?.length === 0 && <EmptyState title={t("page.empty.title")} body={t("page.empty.body")} />}
        {skills && skills.length > 0 && (
          <div style={s.grid}>
            {skills.map((sk) => (
              <SkillCard
                key={sk.id}
                skill={sk}
                onOpen={() => setSelectedId(sk.id)}
                onToggle={(enabled) => update.mutate({ id: sk.id, patch: { enabled } })}
              />
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
