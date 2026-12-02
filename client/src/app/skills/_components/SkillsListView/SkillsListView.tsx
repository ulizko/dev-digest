"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { AppShell } from "../../../../components/app-shell";
import { useSkills, useUpdateSkill } from "../../../../lib/hooks/skills";
import { SkillCard } from "./_components/SkillCard";
import { SkillDrawer, type DrawerState } from "./_components/SkillDrawer";
import { s } from "./styles";

export function SkillsListView() {
  const t = useTranslations("skills");
  const { data: skills, isLoading, isError, refetch } = useSkills();
  const update = useUpdateSkill();
  const [drawer, setDrawer] = React.useState<DrawerState | null>(null);
  const selected = drawer && drawer.mode !== "create" ? skills?.find((sk) => sk.id === drawer.id) : undefined;
  const drawerOpen = drawer?.mode === "create" || selected !== undefined;
  const openCreate = () => setDrawer({ mode: "create" });

  return (
    <AppShell crumb={[{ label: t("page.crumbLab") }, { label: t("page.crumbSkills") }]}>
      {drawer && drawerOpen && (
        <SkillDrawer skill={selected} state={drawer} onChange={setDrawer} onClose={() => setDrawer(null)} />
      )}
      <div style={s.page}>
        <div style={s.header}>
          <h1 style={s.h1}>{t("page.heading")}</h1>
          <Button kind="primary" icon="Plus" onClick={openCreate}>
            {t("page.addSkill")}
          </Button>
        </div>
        {isLoading && (
          <div style={s.grid} data-testid="skills-skeleton">
            <Skeleton height={120} />
            <Skeleton height={120} />
            <Skeleton height={120} />
          </div>
        )}
        {isError && <ErrorState body={t("page.loadError")} onRetry={() => refetch()} />}
        {skills?.length === 0 && (
          <EmptyState
            title={t("page.empty.title")}
            body={t("page.empty.body")}
            cta={t("page.addSkill")}
            onCta={openCreate}
          />
        )}
        {skills && skills.length > 0 && (
          <div style={s.grid}>
            {skills.map((sk) => (
              <SkillCard
                key={sk.id}
                skill={sk}
                onOpen={() => setDrawer({ mode: "view", id: sk.id })}
                onToggle={(enabled) => update.mutate({ id: sk.id, patch: { enabled } })}
              />
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
