"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Drawer } from "@devdigest/ui";
import type { SkillImportPreview, SkillListItem } from "@devdigest/shared";
import {
  useCreateSkill,
  useDeleteSkill,
  useImportSkill,
  useUpdateSkill,
  type SkillDraft,
} from "../../../../../../lib/hooks/skills";
import { notify } from "../../../../../../lib/toast";
import { SkillForm } from "./_components/SkillForm";
import { SkillPreview } from "./_components/SkillPreview";
import { EMPTY_DRAFT } from "./constants";
import { changedFields, isComplete, trimDraft } from "./helpers";
import { s } from "./styles";

export type DrawerState =
  | { mode: "view" | "edit"; id: string }
  | { mode: "create" }
  | { mode: "import"; preview: SkillImportPreview };

const draftOf = ({ name, description, type, body }: SkillDraft): SkillDraft => ({ name, description, type, body });

export function SkillDrawer({
  skill,
  state,
  onChange,
  onClose,
}: {
  skill?: SkillListItem;
  state: DrawerState;
  onChange: (next: DrawerState) => void;
  onClose: () => void;
}) {
  const t = useTranslations("skills");
  const create = useCreateSkill();
  const update = useUpdateSkill();
  const remove = useDeleteSkill();
  const importSkill = useImportSkill();
  const [draft, setDraft] = React.useState<SkillDraft>(() =>
    state.mode === "import" ? draftOf(state.preview) : EMPTY_DRAFT,
  );
  const [confirmingDelete, setConfirmingDelete] = React.useState(false);
  const pending = create.isPending || update.isPending || remove.isPending || importSkill.isPending;

  const view = (id: string) => onChange({ mode: "view", id });

  const save = () => {
    if (state.mode === "import") {
      importSkill.mutate(trimDraft(draft), {
        onSuccess: (saved) => {
          notify.success(t("import.imported", { name: saved.name }));
          view(saved.id);
        },
      });
      return;
    }
    if (state.mode === "create") {
      create.mutate(trimDraft(draft), {
        onSuccess: (created) => {
          notify.success(t("form.created", { name: created.name }));
          view(created.id);
        },
      });
      return;
    }
    if (!skill) return;
    const patch = changedFields(skill, draft);
    if (Object.keys(patch).length === 0) return view(skill.id);
    update.mutate(
      { id: skill.id, patch },
      {
        onSuccess: (saved) => {
          notify.success(t("form.saved", { name: saved.name, version: saved.version }));
          view(saved.id);
        },
      },
    );
  };

  const confirmDelete = () => {
    if (!skill) return;
    remove.mutate(skill.id, {
      onSuccess: () => {
        notify.success(t("form.deleted", { name: skill.name }));
        onClose();
      },
    });
  };

  const startEdit = () => {
    if (!skill) return;
    setDraft(draftOf(skill));
    setConfirmingDelete(false);
    onChange({ mode: "edit", id: skill.id });
  };

  const saveButton = (
    <Button kind="primary" icon="Check" onClick={save} disabled={pending || !isComplete(draft)}>
      {pending ? t("form.saving") : state.mode === "import" ? t("import.save") : t("form.save")}
    </Button>
  );

  let footer: React.ReactNode;
  if (state.mode === "view") {
    footer = (
      <div style={s.footer}>
        <Button icon="Edit" onClick={startEdit}>
          {t("preview.edit")}
        </Button>
      </div>
    );
  } else if (state.mode === "create" || state.mode === "import") {
    footer = (
      <div style={s.footer}>
        {saveButton}
        <Button kind="ghost" onClick={onClose}>
          {t("form.cancel")}
        </Button>
      </div>
    );
  } else if (confirmingDelete) {
    footer = (
      <div style={s.footer}>
        <span style={s.confirmText}>{t("form.confirmDeleteQuestion")}</span>
        <Button kind="danger" onClick={confirmDelete} disabled={pending}>
          {t("form.confirmDelete")}
        </Button>
        <Button kind="ghost" onClick={() => setConfirmingDelete(false)}>
          {t("form.cancel")}
        </Button>
      </div>
    );
  } else {
    footer = (
      <div style={s.footer}>
        {saveButton}
        <Button kind="ghost" onClick={() => view(state.id)}>
          {t("form.cancel")}
        </Button>
        <Button kind="danger" icon="Trash" onClick={() => setConfirmingDelete(true)} style={{ marginLeft: "auto" }}>
          {t("form.delete")}
        </Button>
      </div>
    );
  }

  const title =
    state.mode === "create" ? (
      t("form.createTitle")
    ) : state.mode === "import" ? (
      t("import.title")
    ) : (
      <span className="mono">{skill?.name}</span>
    );

  return (
    <Drawer title={title} onClose={onClose} footer={footer}>
      {state.mode === "view" && skill ? (
        <SkillPreview skill={skill} />
      ) : (
        <>
          {state.mode === "import" && <p style={s.notice}>{t("import.notice")}</p>}
          <SkillForm value={draft} onChange={setDraft} isEdit={state.mode === "edit"} />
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
        </>
      )}
    </Drawer>
  );
}
