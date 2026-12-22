import type {
  ProjectDocument,
  ProjectDocumentList,
  ProjectDocumentText,
  RepoRef,
} from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { readContainedText } from '../../platform/contained-read.js';
import { NotFoundError } from '../../platform/errors.js';
import { RepoRepository, type RepoRow } from '../repos/repository.js';
import { MAX_DOCUMENT_CHARS } from './constants.js';
import { documentType, estimateTokens } from './helpers.js';

/** The `.md` documents of a repository's local clone. Read-only, no LLM. */
export class ProjectContextService {
  private repos: RepoRepository;

  constructor(private container: Container) {
    this.repos = new RepoRepository(container.db);
  }

  async listDocuments(workspaceId: string, repoId: string): Promise<ProjectDocumentList> {
    const repo = await this.getRepo(workspaceId, repoId);
    const folders = this.container.config.projectContextFolders;
    const files = await this.committedFiles(repo);

    const documents: ProjectDocument[] = [];
    // One at a time: a repository can hold hundreds of documents.
    for (const path of files ?? []) {
      const type = documentType(path, folders);
      if (type === null) continue;
      const content = await this.read(repo, path);
      if (content === null) continue;
      documents.push(
        content === 'too_large'
          ? { path, type, state: 'too_large' }
          : { path, type, state: 'usable', tokens: estimateTokens(content.text) },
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
