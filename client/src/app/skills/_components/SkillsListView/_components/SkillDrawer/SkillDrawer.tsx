"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Drawer } from "@devdigest/ui";
import type { SkillImportPreview } from "@devdigest/shared";
import { useCreateSkill, useImportSkill, type SkillDraft } from "@/lib/hooks/skills";
import { notify } from "@/lib/toast";
import { EMPTY_DRAFT, SkillForm, draftOf, isComplete, trimDraft } from "@/components/skill-form";
import { s } from "./styles";

export type DrawerState = { mode: "create" } | { mode: "import"; preview: SkillImportPreview };

/** Creates or imports a skill; the skill's own page takes over once it is saved. */
export function SkillDrawer({
  state,
  onSaved,
  onClose,
}: {
  state: DrawerState;
  onSaved: (id: string) => void;
  onClose: () => void;
}) {
  const t = useTranslations("skills");
  const create = useCreateSkill();
  const importSkill = useImportSkill();
  const [draft, setDraft] = React.useState<SkillDraft>(() =>
    state.mode === "import" ? draftOf(state.preview) : EMPTY_DRAFT,
  );
  const pending = create.isPending || importSkill.isPending;

  const save = () => {
    const [mutation, savedKey] =
      state.mode === "import" ? ([importSkill, "import.imported"] as const) : ([create, "form.created"] as const);
    mutation.mutate(trimDraft(draft), {
      onSuccess: (saved) => {
        notify.success(t(savedKey, { name: saved.name }));
        onSaved(saved.id);
      },
    });
  };

  const footer = (
    <div style={s.footer}>
      <Button kind="primary" icon="Check" onClick={save} disabled={pending || !isComplete(draft)}>
        {pending ? t("form.saving") : state.mode === "import" ? t("import.save") : t("form.save")}
      </Button>
      <Button kind="ghost" onClick={onClose}>
        {t("form.cancel")}
      </Button>
    </div>
  );

  return (
    <Drawer title={state.mode === "import" ? t("import.title") : t("form.createTitle")} onClose={onClose} footer={footer}>
      {state.mode === "import" && <p style={s.notice}>{t("import.notice")}</p>}
      <SkillForm value={draft} onChange={setDraft} isEdit={false} />
      {state.mode === "import" && state.preview.ignored.length > 0 && (
        <section>
          <div style={s.label}>{t("import.ignoredTitle", { count: state.preview.ignored.length })}</div>
          <ul style={s.ignored}>
            {state.preview.ignored.map((path) => (
              <li key={path} className="mono">
                {path}
              </li>
            ))}
          </ul>
        </section>
      )}
    </Drawer>
  );
}
