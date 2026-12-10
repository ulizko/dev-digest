"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { AppShell } from "../../../../../../components/app-shell";
import {
  useConventions,
  useExtractConventions,
  useRejectConvention,
  useUpdateConvention,
} from "../../../../../../lib/hooks/conventions";
import { notify } from "../../../../../../lib/toast";
import { ConventionCard } from "./_components/ConventionCard";
import { ConventionSkillModal } from "./_components/ConventionSkillModal";
import { s } from "./styles";

export function ConventionsView({
  repoId,
  repoName,
  defaultBranch,
}: {
  repoId: string;
  repoName?: string;
  defaultBranch?: string;
}) {
  const t = useTranslations("conventions");
  const { data: candidates, isLoading, isError, refetch } = useConventions(repoId);
  const extract = useExtractConventions(repoId);
  const update = useUpdateConvention(repoId);
  const reject = useRejectConvention(repoId);
  const [modalOpen, setModalOpen] = React.useState(false);
  const accepted = candidates?.filter((c) => c.accepted) ?? [];
  const fullName = repoName ?? t("page.repoFallback");
  const linkTarget = repoName && defaultBranch ? { fullName: repoName, defaultBranch } : null;
  const scan = () =>
    extract.mutate(undefined, {
      onSuccess: (list) => {
        if (list.length === 0) notify.info(t("page.noneFound"));
      },
    });

  return (
    <AppShell crumb={[{ label: t("page.crumbLab") }, { label: t("page.crumbConventions") }]}>
      {modalOpen && (
        <ConventionSkillModal
          repoId={repoId}
          fullName={fullName}
          accepted={accepted}
          onClose={() => setModalOpen(false)}
        />
      )}
      <div style={s.page}>
        <div style={s.header}>
          <div>
            <h1 style={s.h1}>
              {t("page.headingPrefix")}
              <span style={s.repo}>{fullName}</span>
            </h1>
            <p style={s.subtitle}>{t("page.subtitle")}</p>
          </div>
          <div style={s.actions}>
            {candidates && candidates.length > 0 && (
              <Button icon="RefreshCw" disabled={extract.isPending} onClick={scan}>
                {extract.isPending ? t("page.scanning") : t("page.rescan")}
              </Button>
            )}
            <Button kind="primary" icon="Sparkles" disabled={accepted.length === 0} onClick={() => setModalOpen(true)}>
              {t("skill.open", { count: accepted.length })}
            </Button>
          </div>
        </div>
        {isLoading && (
          <div style={s.list}>
            <Skeleton height={140} />
            <Skeleton height={140} />
          </div>
        )}
        {isError && <ErrorState body={t("page.loadError")} onRetry={() => refetch()} />}
        {candidates?.length === 0 && (
          <EmptyState
            icon="ListChecks"
            title={t("page.empty.title")}
            body={t("page.empty.body")}
            cta={extract.isPending ? t("page.scanning") : t("page.empty.cta")}
            ctaLoading={extract.isPending}
            onCta={scan}
          />
        )}
        {candidates && candidates.length > 0 && (
          <>
            <p style={s.count}>{t("page.candidateCount", { count: candidates.length })}</p>
            <div style={s.list}>
              {candidates.map((c) => (
                <ConventionCard
                  key={c.id}
                  candidate={c}
                  repo={linkTarget}
                  onUpdate={(patch) => update.mutate({ id: c.id, patch })}
                  onReject={() => reject.mutate(c.id)}
                />
              ))}
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}
