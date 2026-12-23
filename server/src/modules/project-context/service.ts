import type {
  AgentAttachments,
  DocumentAttachments,
  ProjectDocument,
  ProjectDocumentList,
  ProjectDocumentText,
  RepoRef,
  UnusableReason,
} from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { readContainedText } from '../../platform/contained-read.js';
import { NotFoundError, ValidationError } from '../../platform/errors.js';
import { RepoRepository, type RepoRow } from '../repos/repository.js';
import { SkillsRepository } from '../skills/repository.js';
import { MAX_DOCUMENT_CHARS, REASON_TEXT } from './constants.js';
import { documentType, estimateTokens, isDocumentPath } from './helpers.js';
import { AgentDocumentsRepository, SkillDocumentsRepository } from './repository.js';

export interface UsableDocument {
  path: string;
  text: string;
  tokens: number;
}

export interface SkippedDocument {
  path: string;
  reason: UnusableReason;
  /** Name of the skill an inherited document comes from. */
  skill?: string;
}

type InspectedDocument = UsableDocument | SkippedDocument;

/** A path an agent reviews with; `skill` is set when the agent inherits it. */
interface EffectiveDocument {
  path: string;
  skill?: { id: string; name: string };
}

const toAttachment = (doc: InspectedDocument): DocumentAttachments['attachments'][number] =>
  'reason' in doc
    ? { path: doc.path, state: 'unusable', reason: doc.reason }
    : { path: doc.path, state: 'usable', tokens: doc.tokens };

const toAttachments = (documents: InspectedDocument[]): DocumentAttachments => ({
  attachments: documents.map(toAttachment),
});

const toAgentAttachments = (effective: EffectiveDocument[], documents: InspectedDocument[]): AgentAttachments => {
  const result: AgentAttachments = { attachments: [], inherited: [] };
  documents.forEach((doc, i) => {
    const { skill } = effective[i]!;
    if (skill) result.inherited.push({ ...toAttachment(doc), skill_id: skill.id, skill_name: skill.name });
    else result.attachments.push(toAttachment(doc));
  });
  return result;
};

/** The `.md` documents of a repository's local clone and their attachment to agents and skills. No LLM. */
export class ProjectContextService {
  private repos: RepoRepository;
  private attachments: AgentDocumentsRepository;
  private skills: SkillsRepository;
  private skillAttachments: SkillDocumentsRepository;

  constructor(private container: Container) {
    this.repos = new RepoRepository(container.db);
    this.attachments = new AgentDocumentsRepository(container.db);
    this.skills = new SkillsRepository(container.db);
    this.skillAttachments = new SkillDocumentsRepository(container.db);
  }

  async listDocuments(workspaceId: string, repoId: string): Promise<ProjectDocumentList> {
    const repo = await this.getRepo(workspaceId, repoId);
    const folders = this.container.config.projectContextFolders;
    const files = await this.committedFiles(repo);

    const agentCounts = await this.attachments.agentCounts(repo.id);

    const documents: ProjectDocument[] = [];
    // One at a time: a repository can hold hundreds of documents.
    for (const path of files ?? []) {
      const type = documentType(path, folders);
      if (type === null) continue;
      const content = await this.read(repo, path);
      if (content === null) continue;
      const agent_count = agentCounts.get(path) ?? 0;
      documents.push(
        content === 'too_large'
          ? { path, type, state: 'too_large', agent_count }
          : { path, type, state: 'usable', tokens: estimateTokens(content.text), agent_count },
      );
    }

    return {
      folders,
      cloned: files !== null,
      last_synced_at: repo.lastSyncedAt?.toISOString(),
      documents,
    };
  }

  async readDocument(workspaceId: string, repoId: string, path: string): Promise<ProjectDocumentText> {
    const repo = await this.getRepo(workspaceId, repoId);
    const files = await this.committedFiles(repo);
    // The requested path reaches the filesystem only as an exact entry of Git's index.
    const isDocument =
      files?.includes(path) && documentType(path, this.container.config.projectContextFolders) !== null;
    const content = isDocument ? await this.read(repo, path) : null;
    if (content === null) throw new NotFoundError('Document not found');
    if (content === 'too_large') return { path, state: 'too_large' };
    return { path, state: 'usable', text: content.text, tokens: estimateTokens(content.text) };
  }

  async getAttachments(workspaceId: string, agentId: string, repoId: string): Promise<AgentAttachments> {
    const repo = await this.getAgentRepo(workspaceId, agentId, repoId);
    const effective = await this.effective(agentId, repo.id, await this.attachments.paths(agentId, repo.id));
    return toAgentAttachments(effective, await this.inspect(repo, effective.map((doc) => doc.path)));
  }

  async saveAttachments(
    workspaceId: string,
    agentId: string,
    repoId: string,
    paths: string[],
  ): Promise<AgentAttachments> {
    const repo = await this.getAgentRepo(workspaceId, agentId, repoId);
    // The answer is ready before the write: a failed read must not report a stored save as failed.
    const effective = await this.effective(agentId, repo.id, paths);
    const documents = await this.inspect(repo, effective.map((doc) => doc.path));
    await this.replaceSet(this.attachments, agentId, repo, documents.slice(0, paths.length));
    return toAgentAttachments(effective, documents);
  }

  async getSkillAttachments(workspaceId: string, skillId: string, repoId: string): Promise<DocumentAttachments> {
    const repo = await this.getSkillRepo(workspaceId, skillId, repoId);
    return toAttachments(await this.inspect(repo, await this.skillAttachments.paths(skillId, repo.id)));
  }

  async saveSkillAttachments(
    workspaceId: string,
    skillId: string,
    repoId: string,
    paths: string[],
  ): Promise<DocumentAttachments> {
    const repo = await this.getSkillRepo(workspaceId, skillId, repoId);
    const documents = await this.inspect(repo, paths);
    await this.replaceSet(this.skillAttachments, skillId, repo, documents);
    return toAttachments(documents);
  }

  /** Own paths, then inherited ones, each path once at its first position. */
  private async effective(agentId: string, repoId: string, own: string[]): Promise<EffectiveDocument[]> {
    const documents: EffectiveDocument[] = own.map((path) => ({ path }));
    const seen = new Set(own);
    for (const { path, skillId, skillName } of await this.attachments.inherited(agentId, repoId)) {
      if (seen.has(path)) continue;
      seen.add(path);
      documents.push({ path, skill: { id: skillId, name: skillName } });
    }
    return documents;
  }

  private async replaceSet(
    repository: AgentDocumentsRepository | SkillDocumentsRepository,
    ownerId: string,
    repo: RepoRow,
    documents: InspectedDocument[],
  ): Promise<void> {
    const unusable = documents.filter((doc): doc is SkippedDocument => 'reason' in doc);
    const refused = await repository.replace(
      ownerId,
      repo.id,
      documents.map((doc) => doc.path),
      unusable.map((doc) => doc.path),
    );
    if (refused !== null) {
      const { reason } = unusable.find((doc) => doc.path === refused)!;
      throw new ValidationError(`Cannot attach ${refused}: ${REASON_TEXT[reason]}`, { path: refused, reason });
    }
  }

  /** What a review run of the agent reads now, in attached order. */
  async documentsForRun(
    repo: RepoRow,
    agentId: string,
  ): Promise<{ used: UsableDocument[]; skipped: SkippedDocument[] }> {
    const effective = await this.effective(agentId, repo.id, await this.attachments.paths(agentId, repo.id));
    const paths = effective.map((doc) => doc.path);
    let documents: InspectedDocument[];
    try {
      documents = await this.inspect(repo, paths);
    } catch {
      // A resync can leave the index unreadable for a moment; the review goes on.
      documents = paths.map((path) => ({ path, reason: 'not_found' }));
    }
    const used: UsableDocument[] = [];
    const skipped: SkippedDocument[] = [];
    documents.forEach((doc, i) => {
      const { skill } = effective[i]!;
      if ('text' in doc) used.push(doc);
      else skipped.push(skill ? { ...doc, skill: skill.name } : doc);
    });
    return { used, skipped };
  }

  private async inspect(repo: RepoRow, paths: string[]): Promise<InspectedDocument[]> {
    if (paths.length === 0) return [];
    const files = await this.committedFiles(repo);
    if (files === null) return paths.map((path) => ({ path, reason: 'not_cloned' }));

    const committed = new Set(files);
    const links = new Set(
      paths.every((path) => committed.has(path)) ? [] : await this.container.git.listLinks(this.ref(repo)),
    );
    const throughLink = (path: string) =>
      path.split('/').some((_, i, segments) => links.has(segments.slice(0, i + 1).join('/')));

    const documents: InspectedDocument[] = [];
    for (const path of paths) {
      documents.push(await this.inspectOne(repo, path, committed, throughLink(path)));
    }
    return documents;
  }

  private async inspectOne(
    repo: RepoRow,
    path: string,
    committed: Set<string>,
    linked: boolean,
  ): Promise<InspectedDocument> {
    if (!isDocumentPath(path) || linked) return { path, reason: 'link_or_outside' };
    if (documentType(path, this.container.config.projectContextFolders) === null) {
      return { path, reason: 'outside_folders' };
    }
    const content = committed.has(path) ? await this.read(repo, path) : null;
    if (content === null) return { path, reason: 'not_found' };
    if (content === 'too_large') return { path, reason: 'too_large' };
    return { path, text: content.text, tokens: estimateTokens(content.text) };
  }

  private async getAgentRepo(workspaceId: string, agentId: string, repoId: string): Promise<RepoRow> {
    if (!(await this.container.agentsRepo.getById(workspaceId, agentId))) {
      throw new NotFoundError('Agent not found');
    }
    return this.getRepo(workspaceId, repoId);
  }

  private async getSkillRepo(workspaceId: string, skillId: string, repoId: string): Promise<RepoRow> {
    if (!(await this.skills.getById(workspaceId, skillId))) {
      throw new NotFoundError('Skill not found');
    }
    return this.getRepo(workspaceId, repoId);
  }

  private async getRepo(workspaceId: string, repoId: string): Promise<RepoRow> {
    const repo = await this.repos.getById(workspaceId, repoId);
    if (!repo) throw new NotFoundError('Repo not found');
    return repo;
  }

  private ref(repo: RepoRow): RepoRef {
    return { owner: repo.owner, name: repo.name };
  }

  private async committedFiles(repo: RepoRow): Promise<string[] | null> {
    return repo.clonePath ? this.container.git.listFiles(this.ref(repo)) : null;
  }

  private read(repo: RepoRow, path: string) {
    return readContainedText(this.container.git.clonePathFor(this.ref(repo)), path, MAX_DOCUMENT_CHARS);
  }
}
