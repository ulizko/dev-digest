import type { FastifyBaseLogger } from 'fastify';
import type { BlastRadiusResponse } from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { NotFoundError } from '../../platform/errors.js';
import { MAX_CALLERS_PER_SYMBOL } from '../repo-intel/constants.js';
import { BlastRepository } from './repository.js';
import { toBlastRadius } from './helpers.js';

export class BlastService {
  private repo: BlastRepository;

  constructor(private container: Container) {
    this.repo = new BlastRepository(container.db);
  }

  async get(workspaceId: string, prId: string, log: FastifyBaseLogger): Promise<BlastRadiusResponse> {
    const pull = await this.repo.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');

    const files = await this.repo.getChangedPaths(prId);
    const result = await this.container.repoIntel.getBlastRadius(pull.repoId, files);
    const usedIndex = !result.degraded || result.reason === 'index_partial';
    const sha = usedIndex ? (await this.container.repoIntel.getIndexState(pull.repoId)).lastIndexedSha || null : null;
    const map = toBlastRadius(result, MAX_CALLERS_PER_SYMBOL);

    log.info(
      {
        repoId: pull.repoId,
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
}
