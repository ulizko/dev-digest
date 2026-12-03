"use client";

import { useTranslations } from "next-intl";
import { Button, Dropdown, ErrorState, Skeleton } from "@devdigest/ui";
import type { AgentSkillLink, SkillListItem } from "@devdigest/shared";
import { useAgentSkillLinks, useSetAgentSkills, useSkills, type SkillLinkInput } from "../../../../../../../lib/hooks/skills";
import { SkillLinkRow } from "./_components/SkillLinkRow";
import { appendLink, moveLink, removeLink, toggleLink } from "./helpers";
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

  const byId = new Map(skills.map((sk) => [sk.id, sk]));
  const rows = links.flatMap((l) => {
    const skill = byId.get(l.skill_id);
    return skill ? [{ skill, enabled: l.enabled }] : [];
  });
  const current: SkillLinkInput[] = rows.map((r) => ({ skill_id: r.skill.id, enabled: r.enabled }));
  const send = (next: SkillLinkInput[]) => save.mutate({ agentId, skills: next });

  const enabledCount = rows.filter((r) => r.enabled && r.skill.enabled).length;
  const unlinked = skills.filter((sk) => !links.some((l) => l.skill_id === sk.id));
  const linkItems =
    unlinked.length > 0
      ? unlinked.map((sk) => ({ label: sk.name, onClick: () => send(appendLink(current, sk.id)) }))
      : [{ label: t("skills.allLinked"), muted: true }];

  return (
    <div style={s.wrap}>
      <div style={s.header}>
        <h2 style={s.h2}>{t("skills.title")}</h2>
        <span style={s.count}>{t("skills.enabledCount", { linked: enabledCount, total: rows.length })}</span>
        <span style={s.spacer} />
        <Dropdown
          align="right"
          trigger={
            <Button size="sm" icon="Plus" iconRight="ChevronDown" disabled={busy}>
              {t("skills.link")}
            </Button>
          }
          items={linkItems}
        />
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
              onToggle={() => send(toggleLink(current, r.skill.id))}
              onMove={(delta) => send(moveLink(current, i, delta))}
              onUnlink={() => send(removeLink(current, r.skill.id))}
            />
          ))}
        </ol>
      )}
    </div>
  );
}
