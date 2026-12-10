"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Dropdown, EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { AppShell } from "../../../../components/app-shell";
import { usePreviewSkillImport, useSkills, useUpdateSkill } from "../../../../lib/hooks/skills";
import { notify } from "../../../../lib/toast";
import { SkillCard } from "./_components/SkillCard";
import { SkillDrawer, type DrawerState } from "./_components/SkillDrawer";
import { MAX_IMPORT_BYTES } from "./constants";
import { readAsBase64 } from "./helpers";
import { s } from "./styles";

export function SkillsListView() {
  const t = useTranslations("skills");
  const { data: skills, isLoading, isError, refetch } = useSkills();
  const update = useUpdateSkill();
  const preview = usePreviewSkillImport();
  const fileInput = React.useRef<HTMLInputElement>(null);
  const [drawer, setDrawer] = React.useState<DrawerState | null>(null);
  const selected = drawer && "id" in drawer ? skills?.find((sk) => sk.id === drawer.id) : undefined;
  const drawerOpen = drawer?.mode === "create" || drawer?.mode === "import" || selected !== undefined;
  const openCreate = () => setDrawer({ mode: "create" });

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      notify.error(t("import.tooLarge", { name: file.name }));
      return;
    }
    let content_base64: string;
    try {
      content_base64 = await readAsBase64(file);
    } catch {
      notify.error(t("import.readFailed", { name: file.name }));
      return;
    }
    preview.mutate(
      { filename: file.name, content_base64 },
      { onSuccess: (p) => setDrawer({ mode: "import", preview: p }) },
    );
  };

  return (
    <AppShell crumb={[{ label: t("page.crumbLab") }, { label: t("page.crumbSkills") }]}>
      {drawer && drawerOpen && (
        <SkillDrawer
          key={drawer.mode === "import" ? "import" : "skill"}
          skill={selected}
          state={drawer}
          onChange={setDrawer}
          onClose={() => setDrawer(null)}
        />
      )}
      <input
        ref={fileInput}
        type="file"
        accept=".md,.zip"
        hidden
        data-testid="skill-file-input"
        onChange={onFile}
      />
      <div style={s.page}>
        <div style={s.header}>
          <h1 style={s.h1}>{t("page.heading")}</h1>
          <Dropdown
            align="right"
            trigger={
              <Button kind="primary" icon="Plus" iconRight="ChevronDown" disabled={preview.isPending}>
                {t("page.addSkill")}
              </Button>
            }
            items={[
              { label: t("page.menu.create"), icon: "Edit", onClick: openCreate },
              { label: t("page.menu.fromFile"), icon: "Upload", onClick: () => fileInput.current?.click() },
            ]}
          />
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
