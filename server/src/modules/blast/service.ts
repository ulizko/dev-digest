import type { BlastRadiusResponse, CommitPull, PriorPrs } from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { NotFoundError } from '../../platform/errors.js';
import type { PinoLike } from '../../platform/run-logger.js';
import { MAX_CALLERS_PER_SYMBOL } from '../repo-intel/constants.js';
import { BlastRepository, type BlastPull } from './repository.js';
import { historyFiles, newestCommits, toBlastRadius, toPriorPrs } from './helpers.js';
import {
  HISTORY_COMMITS_PER_FILE,
  HISTORY_CONCURRENCY,
  HISTORY_MAX_COMMITS,
  HISTORY_MAX_FILES,
  HISTORY_MAX_PRS,
} from './constants.js';

async function mapLimited<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += limit) out.push(...(await Promise.all(items.slice(i, i + limit).map(fn))));
  return out;
}

export class BlastService {
  private repo: BlastRepository;

  constructor(private container: Container) {
    this.repo = new BlastRepository(container.db);
  }

  private async pull(workspaceId: string, prId: string): Promise<BlastPull> {
    const pull = await this.repo.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    return pull;
  }

  async get(workspaceId: string, prId: string, log: PinoLike): Promise<BlastRadiusResponse> {
    const pull = await this.pull(workspaceId, prId);
    const files = (await this.repo.getChangedFiles(prId)).map((f) => f.path);
    return this.mapFor(pull.repoId, files, log);
  }

  /** The map for the given paths, for a caller that has its own snapshot of the files. */
  async mapFor(repoId: string, files: string[], log: PinoLike): Promise<BlastRadiusResponse> {
    const result = await this.container.repoIntel.getBlastRadius(repoId, files);
    const usedIndex = !result.degraded || result.reason === 'index_partial';
    const sha = usedIndex ? (await this.container.repoIntel.getIndexState(repoId)).lastIndexedSha || null : null;
    const map = toBlastRadius(result, MAX_CALLERS_PER_SYMBOL);

    log.info(
      {
        repoId,
        files: files.length,
        symbols: map.changed_symbols.length,
        callers: map.downstream.reduce((n, d) => n + d.callers.length, 0),
        degraded: map.degraded,
        reason: map.reason,
      },
      usedIndex ? 'blast radius read from repo-intel index' : 'blast radius: no usable index, best-effort fallback',
    );
    return { ...map, sha };
  }

  async history(workspaceId: string, prId: string): Promise<PriorPrs> {
    const pull = await this.pull(workspaceId, prId);
    const files = historyFiles(await this.repo.getChangedFiles(prId), HISTORY_MAX_FILES);
    const gh = await this.container.github();
    const repo = { owner: pull.owner, name: pull.name };

    const perFile = await mapLimited(files, HISTORY_CONCURRENCY, async (path) =>
      (await gh.listCommitsForPath(repo, pull.base, path, HISTORY_COMMITS_PER_FILE)).map((c) => ({ ...c, path })),
    );
    const commits = newestCommits(perFile.flat(), HISTORY_MAX_COMMITS);
    const pulls = await mapLimited(commits, HISTORY_CONCURRENCY, (c) => gh.listPullsIntroducingCommit(repo, c.sha));
    const pullsBySha: Record<string, CommitPull[]> = Object.fromEntries(commits.map((c, i) => [c.sha, pulls[i]!]));
    return toPriorPrs(commits, pullsBySha, { repo: `${pull.owner}/${pull.name}`, number: pull.number }, HISTORY_MAX_PRS);
  }
}
