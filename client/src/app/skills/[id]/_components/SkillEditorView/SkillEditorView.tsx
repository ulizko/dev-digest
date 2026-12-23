/* /skills/:id — one skill: Config / Context / Preview / Versioning. Tab state lives in ?tab=. */
"use client";

import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Badge, ErrorState, Skeleton, Tabs, Toggle } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { ContextTab } from "@/components/context-tab";
import { VettingBadge, isUnvetted } from "@/components/vetting-badge";
import { useSkill, useUpdateSkill } from "@/lib/hooks/skills";
import { SKILL_TYPE_COLOR } from "@/lib/skill-type-color";
import { ConfigTab } from "./_components/ConfigTab";
import { PreviewTab } from "./_components/PreviewTab";
import { VersionsTab } from "./_components/VersionsTab";
import { TABS } from "./constants";
import { s } from "./styles";

export function SkillEditorView() {
  const t = useTranslations("skills");
  const { id } = useParams<{ id: string }>();
  const search = useSearchParams();
  const router = useRouter();
  const { data: skill, isError, refetch } = useSkill(id);
  const update = useUpdateSkill();

  const requested = search.get("tab");
  const tab = TABS.some((tb) => tb.key === requested) ? requested! : "config";
  const setTab = (next: string) => router.replace(`/skills/${id}?tab=${next}`);
  const crumb = [
    { label: t("page.crumbLab") },
    { label: t("page.crumbSkills"), href: "/skills" },
    { label: skill?.name ?? "…" },
  ];

  if (isError) {
    return (
      <AppShell crumb={crumb}>
        <ErrorState fullScreen body={t("editor.loadError")} onRetry={() => refetch()} />
      </AppShell>
    );
  }

  return (
    <AppShell crumb={crumb}>
      {!skill ? (
        <div style={s.body}>
          <Skeleton height={200} />
        </div>
      ) : (
        <div style={s.wrap}>
          <div style={s.header}>
            <h1 className="mono" style={s.h1}>
              {skill.name}
            </h1>
            <Badge mono color={SKILL_TYPE_COLOR[skill.type].color} bg={SKILL_TYPE_COLOR[skill.type].bg}>
              {t(`listItem.type.${skill.type}`)}
            </Badge>
            <span className="mono" style={s.version}>
              {t("preview.version", { version: skill.version })}
            </span>
            {isUnvetted(skill) && <VettingBadge />}
            <span style={s.spacer} />
            <Toggle
              on={skill.enabled}
              onChange={(enabled) => update.mutate({ id: skill.id, patch: { enabled } })}
              label={t("card.toggleLabel", { name: skill.name })}
            />
          </div>
          <div style={s.tabsBar}>
            <Tabs
              tabs={TABS.map((tb) => ({ key: tb.key, icon: tb.icon, label: t(`editor.tabs.${tb.key}`) }))}
              value={tab}
              onChange={setTab}
              pad="0 24px"
            />
          </div>
          <div style={s.body}>
            {tab === "context" ? (
              <ContextTab owner="skill" ownerId={skill.id} />
            ) : tab === "preview" ? (
              <PreviewTab skill={skill} />
            ) : tab === "versioning" ? (
              <VersionsTab skill={skill} />
            ) : (
              <ConfigTab skill={skill} />
            )}
          </div>
        </div>
      )}
    </AppShell>
  );
}
