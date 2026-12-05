"use client";

import { useTranslations } from "next-intl";
import { FormField, SelectInput, Textarea, TextInput } from "@devdigest/ui";
import type { SkillType } from "@devdigest/shared";
import type { SkillDraft } from "../../../../../../../../lib/hooks/skills";
import { SKILL_TYPES } from "../../constants";

export function SkillForm({
  value,
  onChange,
  isEdit,
}: {
  value: SkillDraft;
  onChange: (d: SkillDraft) => void;
  isEdit: boolean;
}) {
  const t = useTranslations("skills");
  const set = <K extends keyof SkillDraft>(key: K) => (v: SkillDraft[K]) => onChange({ ...value, [key]: v });
  const typeOptions = SKILL_TYPES.map((v) => ({ value: v, label: t(`listItem.type.${v}`) }));

  return (
    <div>
      <FormField label={t("form.name")} required>
        <TextInput
          value={value.name}
          onChange={set("name")}
          placeholder={t("form.namePlaceholder")}
          aria-label={t("form.name")}
          mono
        />
      </FormField>
      <FormField label={t("form.description")} hint={t("form.descriptionHint")} required>
        <Textarea value={value.description} onChange={set("description")} rows={3} label={t("form.description")} />
      </FormField>
      <FormField label={t("form.type")} required>
        <SelectInput
          value={value.type}
          onChange={(v) => set("type")(v as SkillType)}
          options={typeOptions}
          label={t("form.type")}
          mono={false}
        />
      </FormField>
      <FormField label={t("preview.bodyLabel")} hint={isEdit ? t("preview.bodyHint") : undefined} required>
        <Textarea value={value.body} onChange={set("body")} rows={16} label={t("preview.bodyLabel")} mono />
      </FormField>
    </div>
  );
}
