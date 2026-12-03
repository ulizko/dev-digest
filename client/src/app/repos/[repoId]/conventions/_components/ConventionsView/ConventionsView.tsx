"use client";

import { useTranslations } from "next-intl";
import { Button, EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { AppShell } from "../../../../../../components/app-shell";
import {
  useConventions,
  useExtractConventions,
  useRejectConvention,
  useUpdateConvention,
} from "../../../../../../lib/hooks/conventions";
import { ConventionCard } from "./_components/ConventionCard";
import { s } from "./styles";

export function ConventionsView({ repoId, repoName }: { repoId: string; repoName?: string }) {
  const t = useTranslations("conventions");
  const { data: candidates, isLoading, isError, refetch } = useConventions(repoId);
  const extract = useExtractConventions(repoId);
  const update = useUpdateConvention(repoId);
  const reject = useRejectConvention(repoId);

  return (
    <AppShell crumb={[{ label: t("page.crumbLab") }, { label: t("page.crumbConventions") }]}>
      <div style={s.page}>
        <div style={s.header}>
          <div>
            <h1 style={s.h1}>
              {t("page.headingPrefix")}
              <span style={s.repo}>{repoName ?? t("page.repoFallback")}</span>
            </h1>
            <p style={s.subtitle}>{t("page.subtitle")}</p>
          </div>
          {candidates && candidates.length > 0 && (
            <Button icon="RefreshCw" disabled={extract.isPending} onClick={() => extract.mutate()}>
              {extract.isPending ? t("page.scanning") : t("page.rescan")}
            </Button>
          )}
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
            onCta={() => extract.mutate()}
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
