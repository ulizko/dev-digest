import type { FastifyBaseLogger } from 'fastify';
import type { ConventionCandidate, ConventionUpdate, Skill } from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { readContainedFile } from '../../platform/contained-read.js';
import { AppError, NotFoundError, ValidationError } from '../../platform/errors.js';
import { RepoRepository, type RepoRow } from '../repos/repository.js';
import { resolveFeatureModel } from '../settings/feature-models.js';
import { toSkillDto } from '../skills/helpers.js';
import { SkillsRepository } from '../skills/repository.js';
import { CONFIG_FILES, SAMPLE_FILES } from './constants.js';
import {
  ExtractionResponse,
  buildMessages,
  truncateSample,
  verifyCandidates,
  type Sample,
} from './helpers.js';
import { ConventionsRepository, type ConventionRow } from './repository.js';

function toCandidate(row: ConventionRow): ConventionCandidate {
  const { evidencePath, evidenceSnippet, evidenceStartLine, evidenceEndLine, evidenceSha, confidence } = row;
  if (evidencePath === null || evidenceSnippet === null || confidence === null) {
    throw new Error(`Convention ${row.id} has no evidence`);
  }
  return {
    id: row.id,
    rule: row.rule,
    evidence_path: evidencePath,
    evidence_snippet: evidenceSnippet,
    evidence_location:
      evidenceStartLine !== null && evidenceEndLine !== null && evidenceSha !== null
        ? { start_line: evidenceStartLine, end_line: evidenceEndLine, sha: evidenceSha }
        : null,
    confidence,
    accepted: row.accepted,
  };
}

export class ConventionsService {
  private repo: ConventionsRepository;
  private repos: RepoRepository;
  private skills: SkillsRepository;

  constructor(private container: Container) {
    this.repo = new ConventionsRepository(container.db);
    this.repos = new RepoRepository(container.db);
    this.skills = new SkillsRepository(container.db);
  }

  private async requireRepo(workspaceId: string, repoId: string): Promise<RepoRow> {
    const repo = await this.repos.getById(workspaceId, repoId);
    if (!repo) throw new NotFoundError('Repository not found');
    return repo;
  }

  async list(workspaceId: string, repoId: string): Promise<ConventionCandidate[]> {
    await this.requireRepo(workspaceId, repoId);
    return (await this.repo.list(repoId)).map(toCandidate);
  }

  async update(workspaceId: string, repoId: string, id: string, patch: ConventionUpdate): Promise<ConventionCandidate> {
    await this.requireRepo(workspaceId, repoId);
    const row = await this.repo.update(repoId, id, patch);
    if (!row) throw new NotFoundError('Convention not found');
    return toCandidate(row);
  }

  async reject(workspaceId: string, repoId: string, id: string): Promise<void> {
    await this.requireRepo(workspaceId, repoId);
    if (!(await this.repo.remove(repoId, id))) throw new NotFoundError('Convention not found');
  }

  async createSkill(
    workspaceId: string,
    repoId: string,
    input: { name: string; description: string; body: string },
  ): Promise<Skill> {
    await this.requireRepo(workspaceId, repoId);
    const evidenceFiles = await this.repo.acceptedPaths(repoId);
    if (evidenceFiles.length === 0) throw new ValidationError('Accept at least one convention first');
    const row = await this.skills.insert({
      workspaceId,
      ...input,
      type: 'convention',
      source: 'extracted',
      enabled: true,
      evidenceFiles,
    });
    return toSkillDto(row);
  }

  async extract(workspaceId: string, repoId: string, log: FastifyBaseLogger): Promise<ConventionCandidate[]> {
    const repo = await this.requireRepo(workspaceId, repoId);
    if (!repo.clonePath) throw new ValidationError('Repository is not cloned yet');

    const ref = { owner: repo.owner, name: repo.name };
    const sha = await this.container.git.currentHead(ref);
    const samples = await this.sample(repo.clonePath, repoId);
    if (samples.length === 0) throw new ValidationError('Nothing to sample — index the repo first');

    const { provider, model } = await resolveFeatureModel(this.container, workspaceId, 'conventions');
    const llm = await this.container.llm(provider);
    const { data } = await llm.completeStructured({
      model,
      schema: ExtractionResponse,
      schemaName: 'ConventionExtraction',
      messages: buildMessages(samples),
      temperature: 0,
    });

    if ((await this.container.git.currentHead(ref)) !== sha) {
      throw new AppError('repo_changed', 'Repository changed during the scan — run it again', 409);
    }

    const { kept, dropped } = verifyCandidates(data.conventions, samples);
    log.info({ repoId, kept: kept.length, dropped }, 'conventions: extracted');
    await this.repo.replacePending(repoId, workspaceId, kept, sha);
    return this.list(workspaceId, repoId);
  }

  private async sample(clonePath: string, repoId: string): Promise<Sample[]> {
    const ranked = await this.container.repoIntel.getConventionSamples(repoId, SAMPLE_FILES);
    const paths = [...new Set<string>([...CONFIG_FILES, ...ranked])];
    const samples: Sample[] = [];
    for (const path of paths) {
      const text = await readContainedFile(clonePath, path);
      if (text !== null) samples.push({ path, text: truncateSample(text) });
    }
    return samples;
  }
}
