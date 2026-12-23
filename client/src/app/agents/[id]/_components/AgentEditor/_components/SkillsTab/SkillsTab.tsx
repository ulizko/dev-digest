"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { ErrorState, Skeleton } from "@devdigest/ui";
import type { AgentSkillLink, SkillListItem } from "@devdigest/shared";
import { useAgentSkillLinks, useSetAgentSkills, useSkills, type SkillLinkInput } from "../../../../../../../lib/hooks/skills";
import { SkillLinkRow } from "./_components/SkillLinkRow";
import { LinkSkillsMenu } from "./_components/LinkSkillsMenu";
import { moveItem } from "@/lib/move-item";
import { appendLinks, removeLink, toggleLink } from "./helpers";
import { s } from "./styles";

export function SkillsTab({ agentId }: { agentId: string }) {
  const t = useTranslations("agents");
  const skillsQuery = useSkills();
  const linksQuery = useAgentSkillLinks(agentId);
  if (skillsQuery.isError || linksQuery.isError) {
    const retry = () => {
      skillsQuery.refetch();
      linksQuery.refetch();
    };
    return <ErrorState body={t("skills.loadError")} onRetry={retry} />;
  }
  if (!skillsQuery.data || !linksQuery.data) return <Skeleton height={160} />;
  return <LoadedSkillsTab agentId={agentId} skills={skillsQuery.data} links={linksQuery.data} />;
}

function LoadedSkillsTab({
  agentId,
  skills,
  links,
}: {
  agentId: string;
  skills: SkillListItem[];
  links: AgentSkillLink[];
}) {
  const t = useTranslations("agents");
  const save = useSetAgentSkills();
  const busy = save.isPending;
  const [dragged, setDragged] = React.useState<string | null>(null);
  const [target, setTarget] = React.useState<string | null>(null);

  const byId = new Map(skills.map((sk) => [sk.id, sk]));
  const rows = links.flatMap((l) => {
    const skill = byId.get(l.skill_id);
    return skill ? [{ skill, enabled: l.enabled }] : [];
  });
  const current: SkillLinkInput[] = rows.map((r) => ({ skill_id: r.skill.id, enabled: r.enabled }));
  const send = (next: SkillLinkInput[]) => save.mutate({ agentId, skills: next });

  const endDrag = () => {
    setDragged(null);
    setTarget(null);
  };
  const drop = (onto: string) => {
    const from = current.findIndex((l) => l.skill_id === dragged);
    const to = current.findIndex((l) => l.skill_id === onto);
    endDrag();
    if (!busy && from >= 0 && to >= 0 && from !== to) send(moveItem(current, from, to));
  };

  const enabledCount = rows.filter((r) => r.enabled && r.skill.enabled).length;
  const unlinked = skills.filter((sk) => !links.some((l) => l.skill_id === sk.id));

  return (
    <div style={s.wrap}>
      <div style={s.header}>
        <h2 style={s.h2}>{t("skills.title")}</h2>
        <span style={s.count}>{t("skills.enabledCount", { linked: enabledCount, total: rows.length })}</span>
        <span style={s.spacer} />
        <LinkSkillsMenu skills={unlinked} disabled={busy} onLink={(ids) => send(appendLinks(current, ids))} />
      </div>
      <p style={s.hint}>{t("skills.orderHint")}</p>
      {rows.length === 0 ? (
        <p style={s.empty}>{t("skills.empty")}</p>
      ) : (
        <ol style={s.list}>
          {rows.map((r, i) => (
            <SkillLinkRow
              key={r.skill.id}
              skill={r.skill}
              enabled={r.enabled}
              isFirst={i === 0}
              isLast={i === rows.length - 1}
              busy={busy}
              dropTarget={target === r.skill.id}
              onToggle={() => send(toggleLink(current, r.skill.id))}
              onMove={(delta) => send(moveItem(current, i, i + delta))}
              onUnlink={() => send(removeLink(current, r.skill.id))}
              onDragStart={() => setDragged(r.skill.id)}
              onDragOver={dragged ? () => setTarget(r.skill.id) : undefined}
              onDrop={() => drop(r.skill.id)}
              onDragEnd={endDrag}
            />
          ))}
        </ol>
      )}
    </div>
  );
}
