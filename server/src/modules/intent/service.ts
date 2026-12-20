import type { PrIntent, PrIntentResponse } from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { NotFoundError } from '../../platform/errors.js';
import { readContainedFile } from '../../platform/contained-read.js';
import { RunLogger, type PinoLike } from '../../platform/run-logger.js';
import { withTimeout } from '../../platform/resilience.js';
import { resolveFeatureModel } from '../settings/feature-models.js';
import { IntentRepository, type IntentPull, type IntentRow } from './repository.js';
import {
  assembleEvidence,
  buildIntentMessages,
  composeIntent,
  extractDocLinks,
  extractIssueRefs,
  fallbackIntent,
  inputHash,
  isSafeDocPath,
  PrIntentClassification,
  type IntentDraft,
  type IntentEvidence,
  type RawDoc,
} from './helpers.js';
import { CHANGED_DOC_PATH, INTENT_MAX_TOKENS, INTENT_TIMEOUT_MS, MAX_DOCS } from './constants.js';

const SCHEMA_FAILURE = /failed schema/i;

function toPrIntent(row: IntentRow): PrIntent {
  return {
    intent: row.intent,
    in_scope: row.inScope,
    out_of_scope: row.outOfScope,
    category: row.category as PrIntent['category'],
    confidence: row.confidence as PrIntent['confidence'],
    sources: row.sources,
    warnings: row.warnings,
    model: row.model,
    cost_usd: row.costUsd,
    head_sha: row.headSha ?? '',
    computed_at: row.computedAt.toISOString(),
  };
}

function sourcesLine(evidence: IntentEvidence): string {
  const used = evidence.sources
    .filter((s) => s.used)
    .map((s) => (s.kind === 'spec' || s.kind === 'issue' ? `${s.kind} ${s.ref}` : s.kind));
  const skipped = evidence.sources.filter((s) => s.kind === 'external_link').length;
  return `intent: sources: ${used.join(', ') || 'none'}${skipped ? `; skipped: ${skipped} external link(s)` : ''}`;
}

export class IntentService {
  private repo: IntentRepository;

  constructor(private container: Container) {
    this.repo = new IntentRepository(container.db);
  }

  async get(workspaceId: string, prId: string): Promise<PrIntentResponse> {
    const pull = await this.pull(workspaceId, prId);
    const row = await this.repo.get(prId);
    if (!row) return { intent: null, stale: false };
    return { intent: toPrIntent(row), stale: row.headSha !== pull.headSha };
  }

  async recompute(workspaceId: string, prId: string, log: PinoLike): Promise<PrIntentResponse> {
    const pull = await this.pull(workspaceId, prId);
    const runLog = new RunLogger(this.container.runBus, [], log, { prId });
    const intent = await this.compute(workspaceId, pull, runLog, true);
    return { intent, stale: false };
  }

  async resolveForReview(
    workspaceId: string,
    pull: { id: string; number: number; title: string; body: string | null; branch: string; headSha: string },
    repo: { owner: string; name: string; clonePath: string | null },
    runLog: RunLogger,
  ): Promise<PrIntent | undefined> {
    try {
      const target: IntentPull = {
        id: pull.id,
        number: pull.number,
        title: pull.title,
        body: pull.body,
        branch: pull.branch,
        headSha: pull.headSha,
        owner: repo.owner,
        name: repo.name,
        clonePath: repo.clonePath,
      };
      return await this.compute(workspaceId, target, runLog, false);
    } catch (err) {
      runLog.info(`intent: skipped — ${(err as Error).message}`);
      return undefined;
    }
  }

  private async pull(workspaceId: string, prId: string): Promise<IntentPull> {
    const pull = await this.repo.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    return pull;
  }

  private async compute(
    workspaceId: string,
    pull: IntentPull,
    runLog: RunLogger,
    force: boolean,
  ): Promise<PrIntent> {
    const evidence = await this.gatherEvidence(pull);
    const choice = await resolveFeatureModel(this.container, workspaceId, 'review_intent');
    const modelId = `${choice.provider}/${choice.model}`;
    const messages = buildIntentMessages(evidence);
    const hash = inputHash(messages, modelId);

    runLog.info(sourcesLine(evidence), {
      prId: pull.id,
      sources: evidence.sources,
      truncated: evidence.truncated,
    });

    const saved = await this.repo.get(pull.id);
    if (!force && saved?.inputHash === hash) {
      const cached = toPrIntent(saved);
      runLog.result(
        `intent: cached (computed ${cached.computed_at}) category=${cached.category} confidence=${cached.confidence}`,
        { prId: pull.id, cached: true, category: cached.category, confidence: cached.confidence },
      );
      return cached;
    }

    runLog.tool(`intent: resolving (${modelId})`);
    const t0 = Date.now();
    let draft: IntentDraft;
    let result: { model: string; tokensIn: number; tokensOut: number; costUsd: number | null; attempts: number } | null =
      null;
    try {
      const llm = await this.container.llm(choice.provider);
      const res = await withTimeout(
        llm.completeStructured({
          model: choice.model,
          schema: PrIntentClassification,
          schemaName: 'PrIntentClassification',
          messages,
          temperature: 0,
          maxRetries: 1,
          maxTokens: INTENT_MAX_TOKENS,
          sessionId: `${pull.owner}/${pull.name}#${pull.number}:intent`,
        }),
        INTENT_TIMEOUT_MS,
      );
      result = res;
      draft = composeIntent(evidence, res.data);
    } catch (err) {
      const reason = (err as Error).message;
      const invalid = SCHEMA_FAILURE.test(reason);
      draft = fallbackIntent(evidence, invalid ? 'classifier_invalid' : 'classifier_unavailable');
      runLog.info(
        `intent: classifier ${invalid ? 'invalid' : 'unavailable'} (${reason}) — rule-based fallback, confidence low`,
        {
          prId: pull.id,
          provider: choice.provider,
          model: choice.model,
          latencyMs: Date.now() - t0,
          category: draft.category,
          confidence: draft.confidence,
          fallback: true,
          warnings: draft.warnings,
        },
      );
    }
    const latencyMs = Date.now() - t0;
    runLog.tool(`intent: done (${latencyMs}ms)`);

    if (draft.warnings.includes('injection_suspected')) {
      runLog.info('intent: injection suspected in PR content — confidence capped at low');
    }
    if (result) {
      runLog.result(
        `intent: category=${draft.category} confidence=${draft.confidence} · tokens ${result.tokensIn}→${result.tokensOut} · cost ${
          result.costUsd == null ? 'n/a' : `$${result.costUsd}`
        }`,
        {
          prId: pull.id,
          provider: choice.provider,
          model: result.model,
          tokensIn: result.tokensIn,
          tokensOut: result.tokensOut,
          costUsd: result.costUsd,
          latencyMs,
          attempts: result.attempts,
          category: draft.category,
          confidence: draft.confidence,
          fallback: false,
          warnings: draft.warnings,
        },
      );
    }

    const row = await this.repo.upsert(pull.id, {
      intent: draft.intent,
      inScope: draft.in_scope,
      outOfScope: draft.out_of_scope,
      category: draft.category,
      confidence: draft.confidence,
      sources: draft.sources,
      warnings: draft.warnings,
      headSha: pull.headSha,
      inputHash: result ? hash : null,
      model: result?.model ?? null,
      costUsd: result?.costUsd ?? null,
    });
    return toPrIntent(row);
  }

  private async gatherEvidence(pull: IntentPull): Promise<IntentEvidence> {
    const [paths, commits] = await Promise.all([this.repo.changedPaths(pull.id), this.repo.commitSubjects(pull.id)]);
    const body = pull.body ?? '';
    const links = extractDocLinks(body, pull.owner, pull.name, pull.branch);
    const changedDocs = paths.filter((p) => CHANGED_DOC_PATH.test(p) && isSafeDocPath(p));
    const docPaths = [...new Set([...links.docs, ...changedDocs])].slice(0, MAX_DOCS);
    const issueRefs = extractIssueRefs(body, pull.number, pull.owner, pull.name);

    const gh = await this.container.github().catch(() => null);
    const ref = { owner: pull.owner, name: pull.name };

    const specs = await Promise.all(
      docPaths.map(async (path): Promise<RawDoc> => {
        let githubFailed = gh === null;
        if (gh) {
          try {
            const text = await gh.getFileContent(ref, path, pull.headSha);
            return { kind: 'spec', ref: path, text, note: text === null ? 'not_found' : null };
          } catch {
            githubFailed = true;
          }
        }
        const text =
          githubFailed && pull.clonePath ? await readContainedFile(pull.clonePath, path) : null;
        return text === null
          ? { kind: 'spec', ref: path, text: null, note: 'not_found' }
          : { kind: 'spec', ref: path, text, note: 'from_clone_default_branch' };
      }),
    );

    const issues = await Promise.all(
      issueRefs.map(async (n): Promise<RawDoc> => {
        try {
          if (!gh) throw new Error('no github');
          const issue = await gh.getIssue(ref, n);
          return { kind: 'issue', ref: `#${n}`, text: `${issue.title}\n\n${issue.body ?? ''}`, note: null };
        } catch {
          return { kind: 'issue', ref: `#${n}`, text: null, note: 'github_unavailable' };
        }
      }),
    );

    return assembleEvidence({
      title: pull.title,
      body,
      branch: pull.branch,
      commits,
      paths,
      docs: [...specs, ...issues],
      external: links.external,
    });
  }
}
