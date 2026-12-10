"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, FormField, Modal, TextInput, Textarea } from "@devdigest/ui";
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
  const [body, setBody] = React.useState(() => buildSkillBody(fullName, accepted));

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
            disabled={create.isPending || !name.trim() || !description.trim() || !body.trim()}
          >
            {create.isPending ? t("skill.saving") : t("skill.save")}
          </Button>
        </div>
      }
    >
      <div style={s.body}>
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
