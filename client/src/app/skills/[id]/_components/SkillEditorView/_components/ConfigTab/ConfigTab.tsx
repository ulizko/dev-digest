"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { SkillForm, changedFields, draftOf, isComplete } from "@/components/skill-form";
import { useDeleteSkill, useUpdateSkill } from "@/lib/hooks/skills";
import { useConfirm } from "@/lib/confirm";
import { notify } from "@/lib/toast";
import { s } from "./styles";

export function ConfigTab({ skill }: { skill: Skill }) {
  const t = useTranslations("skills");
  const router = useRouter();
  const confirm = useConfirm();
  const update = useUpdateSkill();
  const remove = useDeleteSkill();
  const [draft, setDraft] = React.useState(() => draftOf(skill));
  const patch = changedFields(skill, draft);
  const dirty = Object.keys(patch).length > 0;
  const pending = update.isPending || remove.isPending;

  const save = () =>
    update.mutate(
      { id: skill.id, patch },
      {
        onSuccess: (saved) => {
          setDraft(draftOf(saved));
          notify.success(t("form.saved", { name: saved.name, version: saved.version }));
        },
      },
    );

  const deleteSkill = async () => {
    const ok = await confirm({
      title: t("form.deleteConfirmTitle", { name: skill.name }),
      body: t("form.deleteConfirmBody"),
      confirmLabel: t("form.deleteConfirm"),
    });
    if (!ok) return;
    remove.mutate(skill.id, {
      onSuccess: () => {
        notify.success(t("form.deleted", { name: skill.name }));
        router.push("/skills");
      },
    });
  };

  return (
    <div style={s.wrap}>
      <SkillForm value={draft} onChange={setDraft} isEdit />
      <div style={s.footer}>
        <Button kind="primary" icon="Check" onClick={save} disabled={pending || !dirty || !isComplete(draft)}>
          {update.isPending ? t("form.saving") : t("form.save")}
        </Button>
        <Button kind="ghost" onClick={() => setDraft(draftOf(skill))} disabled={pending || !dirty}>
          {t("form.cancel")}
        </Button>
        <Button kind="danger" icon="Trash" onClick={deleteSkill} disabled={pending} style={s.delete}>
          {t("form.delete")}
        </Button>
      </div>
    </div>
  );
}
