import type { BlastRadiusResponse, BriefNote, PrBrief, PrBriefResponse } from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { AppError, ConfigError, InvalidModelAnswerError, NotFoundError } from '../../platform/errors.js';
import { TimeoutError, withTimeout } from '../../platform/resilience.js';
import type { PinoLike } from '../../platform/run-logger.js';
import { StructuredOutputError } from '../../platform/structured.js';
import { BlastService } from '../blast/service.js';
import { IntentService } from '../intent/service.js';
import { ProjectContextService } from '../project-context/service.js';
import { resolveFeatureModel } from '../settings/feature-models.js';
import { classifyFile } from '../smart-diff/helpers.js';
import {
  ANSWER_DEADLINE_MS,
  ANSWER_MAX_TOKENS,
  ANSWER_SCHEMA_NAME,
  BRIEF_ERRORS,
  COMMIT_DEADLINE_MS,
  MODEL_DEADLINE_MS,
} from './constants.js';
import { BriefAnswer, changedLines, cleanText, verifyAnswer } from './helpers.js';
import { buildBriefMessages, fitFacts, toRanges, type BriefFacts } from './prompt.js';
import { BriefRepository, type BriefSnapshot } from './repository.js';

export interface CollectedFacts {
  facts: BriefFacts;
  notes: BriefNote[];
  /** The commit all the file facts came from. */
  headSha: string;
  files: BriefSnapshot['files'];
  map: BlastRadiusResponse;
}

const briefError = (code: keyof typeof BRIEF_ERRORS) => {
  const [status, message] = BRIEF_ERRORS[code];
  return new AppError(code, message, status);
};

/** Checked before every wait: `withTimeout` waits without limit when given 0 or less. */
const timeLeft = (deadline: number) => {
  const left = deadline - Date.now();
  if (left <= 0) throw briefError('brief_timeout');
  return left;
};

const within = <T>(deadline: number, work: () => Promise<T>): Promise<T> => {
  const left = timeLeft(deadline);
  return withTimeout(work(), left).catch((err) => {
    throw err instanceof TimeoutError ? briefError('brief_timeout') : err;
  });
};

/** Error messages and details can hold prompt or answer text; these two cannot. */
const errorId = (err: unknown) => {
  const e = err as { name?: string; code?: string; cause?: { code?: string } };
  return { name: e.name, code: e.cause?.code ?? e.code };
};

export class BriefService {
  private repo: BriefRepository;
  private intent: IntentService;
  private blast: BlastService;
  private projectContext: ProjectContextService;
  /** PRs being generated. In memory: one API instance per database, and a restart frees them all. */
  private running = new Set<string>();

  constructor(private container: Container) {
    this.repo = new BriefRepository(container.db);
    this.intent = new IntentService(container);
    this.blast = new BlastService(container);
    this.projectContext = new ProjectContextService(container);
  }

  async get(workspaceId: string, prId: string): Promise<PrBriefResponse> {
    const pr = await this.pull(workspaceId, prId);
    const brief = (await this.repo.get(prId)) as PrBrief | undefined;
    return { brief: brief ?? null, outdated: !!brief && brief.head_sha !== pr.headSha };
  }

  async generate(workspaceId: string, requestedId: string, log: PinoLike): Promise<PrBriefResponse> {
    const started = Date.now();
    const pr = await within(started + MODEL_DEADLINE_MS, () => this.pull(workspaceId, requestedId));
    // The stored id: the requested one may differ in letter case and pass the lock.
    const prId = pr.id;
    if (this.running.has(prId)) throw briefError('brief_in_progress');
    this.running.add(prId);
    try {
      const brief = await this.compose(workspaceId, prId, pr.number, started, log);
      const headSha = await this.store(prId, brief, started, log);
      return { brief, outdated: headSha !== brief.head_sha };
    } catch (err) {
      // Only our own reasons pass: any other error may carry text in its details.
      if (err instanceof NotFoundError || (err instanceof AppError && err.code.startsWith('brief_'))) throw err;
      log.error({ prId, ...errorId(err) }, 'brief generation failed');
      throw briefError('brief_failed');
    } finally {
      this.running.delete(prId);
    }
  }

  private async pull(workspaceId: string, prId: string) {
    const pr = await this.repo.getPull(workspaceId, prId);
    if (!pr) throw new NotFoundError('Pull request not found');
    return pr;
  }

  /** Facts, one model call, checks. */
  private async compose(
    workspaceId: string,
    prId: string,
    prNumber: number,
    started: number,
    log: PinoLike,
  ): Promise<PrBrief> {
    const deadline = started + MODEL_DEADLINE_MS;
    const collected = await within(deadline, () => this.collect(workspaceId, prId, log));
    const fitted = fitFacts(collected.facts, (text) => this.container.tokenizer.count(text, { upperBound: true }));
    const { provider, model } = await within(deadline, () => resolveFeatureModel(this.container, workspaceId, 'risk_brief'));
    const llm = await within(deadline, () => this.container.llm(provider)).catch((err) => {
      throw err instanceof ConfigError ? briefError('brief_no_api_key') : err;
    });

    const left = timeLeft(deadline);
    const callStarted = Date.now();
    const record = (outcome: string, extra: object = {}) =>
      log.info(
        { prId, outcome, provider, model, durationMs: Date.now() - callStarted, ...extra },
        'brief model call',
      );

    const answered = await withTimeout(
      llm.completeStructured({
        model,
        schema: BriefAnswer,
        schemaName: ANSWER_SCHEMA_NAME,
        messages: buildBriefMessages(fitted.facts),
        temperature: 0,
        maxRetries: 0,
        maxTokens: ANSWER_MAX_TOKENS,
        timeoutMs: left,
        sessionId: `${prId}:${prNumber}:brief`,
      }),
      left,
    ).catch((err) => {
      const code =
        err instanceof TimeoutError
          ? 'brief_timeout'
          : err instanceof StructuredOutputError || err instanceof InvalidModelAnswerError
            ? 'brief_invalid_answer'
            : 'brief_provider_unavailable';
      record(code);
      throw briefError(code);
    });

    // A count of 0 means the provider sent no usage: a real answer never has 0 tokens.
    const usage = {
      tokensIn: answered.tokensIn || null,
      tokensOut: answered.tokensOut || null,
      costUsd: answered.costUsd,
    };
    const known = Object.fromEntries(Object.entries(usage).filter(([, value]) => value !== null));
    if (Date.now() >= deadline) {
      record('brief_timeout', known);
      throw briefError('brief_timeout');
    }
    const verified = verifyAnswer(answered.data, collected.files, collected.map);
    record('success', { ...known, dropped: verified.dropped });

    return {
      summary: cleanText(answered.data.summary),
      risks: verified.risks,
      review_focus: verified.reviewFocus,
      notes: [...collected.notes, ...fitted.notes],
      head_sha: collected.headSha,
      model: answered.model,
      generated_at: new Date().toISOString(),
      cost_usd: usage.costUsd,
      tokens_in: usage.tokensIn,
      tokens_out: usage.tokensOut,
    };
  }

  private async store(prId: string, brief: PrBrief, started: number, log: PinoLike): Promise<string> {
    const left = timeLeft(started + ANSWER_DEADLINE_MS);
    try {
      return await withTimeout(
        this.repo.save(prId, brief, () => void timeLeft(started + COMMIT_DEADLINE_MS)),
        left,
      );
    } catch (err) {
      if (err instanceof AppError) throw err;
      if (err instanceof TimeoutError) throw briefError('brief_timeout');
      log.error({ prId, ...errorId(err) }, 'brief not saved');
      throw briefError('brief_not_saved');
    }
  }

  async collect(workspaceId: string, prId: string, log: PinoLike): Promise<CollectedFacts> {
    const snapshot = await this.repo.snapshot(workspaceId, prId);
    if (!snapshot) throw new NotFoundError('Pull request not found');
    const { pr, repo, files } = snapshot;
    const headSha = pr.filesHeadSha ?? pr.headSha;
    const notes: BriefNote[] = [];

    const { intent } = await this.intent.get(workspaceId, prId);
    if (!intent) notes.push({ about: 'intent', what: 'missing' });
    else if (intent.head_sha !== headSha) notes.push({ about: 'intent', what: 'other_commit' });

    const map = await this.blast.mapFor(repo.id, files.map((f) => f.path), log);
    const callers = map.downstream.flatMap((d) => d.callers);
    const missing = map.degraded && map.changed_symbols.length === 0 && callers.length === 0;
    if (map.degraded) notes.push({ about: 'blast', what: missing ? 'missing' : 'incomplete' });

    const documents = await this.documents(repo, prId, notes);

    const facts: BriefFacts = {
      title: pr.title,
      description: pr.body ?? '',
      intent: intent && { intent: intent.intent, in_scope: intent.in_scope, out_of_scope: intent.out_of_scope },
      blast: missing
        ? null
        : {
            summary: map.summary,
            symbols: [...new Set(map.changed_symbols.map((s) => s.name))],
            callers: [...new Set(callers.map((c) => `${c.file}:${c.line}`))],
          },
      files: files.map((f) => ({
        path: f.path,
        role: classifyFile(f.path),
        additions: f.additions,
        deletions: f.deletions,
        ranges: toRanges(changedLines(f.patch) ?? []),
      })),
      documents,
    };
    return { facts, notes, headSha, files, map };
  }

  /** The usable effective documents of the reviewing agents, each path once. */
  private async documents(repo: BriefSnapshot['repo'], prId: string, notes: BriefNote[]) {
    const agents = await this.repo.reviewingAgents(prId);
    if (agents.length === 0) notes.push({ about: 'documents', what: 'no_review' });
    const used = new Map<string, string>();
    const unusable = new Set<string>();
    for (const agent of agents) {
      const result = await this.projectContext.documentsForRun(repo, agent.id);
      for (const doc of result.used) if (!used.has(doc.path)) used.set(doc.path, doc.text);
      for (const doc of result.skipped) unusable.add(doc.path);
    }
    for (const path of unusable) notes.push({ about: 'documents', what: 'unusable', path });
    if (agents.length > 0 && used.size === 0 && unusable.size === 0) {
      notes.push({ about: 'documents', what: 'none_attached' });
    }
    return [...used].map(([path, text]) => ({ path, text }));
  }
}
