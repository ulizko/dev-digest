"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import type { AgentAttachments } from "@devdigest/shared";
import { MAX_DOCUMENT_CHARS } from "@/lib/project-context";
import { s as row } from "../DocumentRow/styles";
import { s } from "../../styles";

/** Read-only: these are detached in the skill they come from. */
export function InheritedSection({ documents }: { documents: AgentAttachments["inherited"] }) {
  const t = useTranslations("context");
  if (documents.length === 0) return null;
  return (
    <>
      <h3 style={s.h3}>{t("attach.inherited.title")}</h3>
      <ul aria-label={t("attach.inherited.listLabel")} style={s.list}>
        {documents.map((d) => {
          const slash = d.path.lastIndexOf("/");
          return (
            <li key={d.path} style={row.row(false)}>
              <span style={row.file}>
                <span className="mono" style={row.name}>
                  {d.path.slice(slash + 1)}
                </span>
                <span style={row.meta}>
                  <span>{d.path.slice(0, Math.max(slash, 0))}</span>
                </span>
              </span>
              <Link
                href={`/skills/${d.skill_id}?tab=context`}
                aria-label={t("attach.inherited.openSkill", { skill: d.skill_name, path: d.path })}
                style={s.skillLink}
              >
                {d.skill_name}
              </Link>
              {d.state === "usable" ? (
                <span style={row.tokens}>{t("tokens", { count: d.tokens ?? 0 })}</span>
              ) : (
                <span style={row.reason}>{t(`reason.${d.reason ?? "not_found"}`, { limit: MAX_DOCUMENT_CHARS })}</span>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
