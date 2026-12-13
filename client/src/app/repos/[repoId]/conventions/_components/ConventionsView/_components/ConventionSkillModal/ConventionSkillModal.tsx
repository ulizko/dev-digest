"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Checkbox, FormField, Modal, TextInput, Textarea } from "@devdigest/ui";
import type { ConventionCandidate } from "@devdigest/shared";
import { useCreateConventionSkill } from "../../../../../../../../lib/hooks/conventions";
import { notify } from "../../../../../../../../lib/toast";
import { buildSkillBody } from "./helpers";
import { s } from "./styles";

export function ConventionSkillModal({
  repoId,
  fullName,
  accepted,
  onClose,
}: {
  repoId: string;
  fullName: string;
  accepted: ConventionCandidate[];
  onClose: () => void;
}) {
  const t = useTranslations("conventions");
  const create = useCreateConventionSkill(repoId);
  const [name, setName] = React.useState("repo-conventions");
  const [description, setDescription] = React.useState(`Coding conventions extracted from ${fullName}.`);
  const [items] = React.useState(accepted);
  const [selected, setSelected] = React.useState(() => new Set(items.map((c) => c.id)));
  const [body, setBody] = React.useState(() => buildSkillBody(fullName, items));

  const select = (next: Set<string>) => {
    setSelected(next);
    setBody(buildSkillBody(fullName, items.filter((c) => next.has(c.id))));
  };
  const toggle = (id: string) => {
    const next = new Set(selected);
    if (!next.delete(id)) next.add(id);
    select(next);
  };
  const allSelected = selected.size === items.length;

  const save = () =>
    create.mutate(
      { name: name.trim(), description: description.trim(), body },
      {
        onSuccess: (skill) => {
          notify.success(t("skill.saved", { name: skill.name }));
          onClose();
        },
      },
    );

  return (
    <Modal
      width={640}
      title={t("skill.title")}
      onClose={onClose}
      footer={
        <div style={s.footer}>
          <Button kind="ghost" onClick={onClose}>
            {t("skill.cancel")}
          </Button>
          <Button
            kind="primary"
            onClick={save}
            disabled={create.isPending || selected.size === 0 || !name.trim() || !description.trim() || !body.trim()}
          >
            {create.isPending ? t("skill.saving") : t("skill.save")}
          </Button>
        </div>
      }
    >
      <div style={s.body}>
        <FormField
          label={t("skill.conventions", { selected: selected.size, total: items.length })}
          hint={t("skill.selectionHint")}
          right={
            <Button kind="tertiary" size="sm" onClick={() => select(new Set(allSelected ? [] : items.map((c) => c.id)))}>
              {allSelected ? t("skill.clearAll") : t("skill.selectAll")}
            </Button>
          }
        >
          <div role="group" aria-label={t("skill.conventionsGroup")} style={s.list}>
            {items.map((c) => (
              <Checkbox key={c.id} checked={selected.has(c.id)} onChange={() => toggle(c.id)} label={c.rule} />
            ))}
          </div>
        </FormField>
        <FormField label={t("skill.name")} required>
          <TextInput value={name} onChange={setName} mono aria-label={t("skill.name")} />
        </FormField>
        <FormField label={t("skill.description")} required>
          <TextInput value={description} onChange={setDescription} aria-label={t("skill.description")} />
        </FormField>
        <FormField label={t("skill.body")} required>
          <Textarea value={body} onChange={setBody} rows={12} mono label={t("skill.body")} />
        </FormField>
      </div>
    </Modal>
  );
}
