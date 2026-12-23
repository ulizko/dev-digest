/**
 * Manual resync — `RepoIntelService.resyncRepo`.
 *
 * Resync = update the clone, record the time, THEN enqueue the incremental
 * indexer. These tests assert the WIRING with stubbed repositories and jobs;
 * the real Git + DB path is in resync.it.test.ts.
 */
import { describe, it, expect } from 'vitest';
import { RepoIntelService } from '../src/modules/repo-intel/service.js';
import { MockGitClient } from '../src/adapters/mocks.js';
import { REFRESH_JOB_KIND } from '../src/modules/repo-intel/constants.js';
import type { RepoRepository } from '../src/modules/repos/repository.js';
import type { Container } from '../src/platform/container.js';

function makeService(opts: { clonePath?: string | null; enqueue?: () => Promise<never> } = {}) {
  const git = new MockGitClient({});
  const synced: string[] = [];
  const enqueued: unknown[][] = [];
  const clonePath = opts.clonePath === undefined ? '/mock/clone' : opts.clonePath;
  const container = {
    git,
    db: {}, // never queried — service.repos is overridden below
    jobs: {
      enqueue: async (...args: unknown[]) => {
        enqueued.push(args);
        await opts.enqueue?.();
        return { id: 'j1', done: Promise.resolve() };
      },
    },
  } as unknown as Container;

  const service = new RepoIntelService(container);
  (service as unknown as { repos: RepoRepository }).repos = {
    getById: async () => ({ id: 'r1', owner: 'acme', name: 'app', clonePath }),
    markSynced: async (id: string) => {
      synced.push(id);
    },
  } as unknown as RepoRepository;
  return { service, git, synced, enqueued };
}

describe('RepoIntelService.resyncRepo', () => {
  it('syncs the clone, records the time and enqueues one incremental index', async () => {
    const { service, git, synced, enqueued } = makeService();

    await service.resyncRepo('w1', 'r1');

    expect(git.syncs).toEqual([{ repo: { owner: 'acme', name: 'app' } }]);
    expect(synced).toEqual(['r1']);
    expect(enqueued).toEqual([['w1', REFRESH_JOB_KIND, { repoId: 'r1', owner: 'acme', name: 'app' }]]);
  });

  it('throws without fetching when the repo is not cloned', async () => {
    const { service, git, enqueued } = makeService({ clonePath: null });

    await expect(service.resyncRepo('w1', 'r1')).rejects.toThrow('not cloned');
    expect(git.syncs).toHaveLength(0);
    expect(enqueued).toHaveLength(0);
  });

  it('throws the sync error without URL credentials and enqueues nothing', async () => {
    const { service, git, synced, enqueued } = makeService();
    git.sync = async () => {
      throw new Error("unable to access 'https://x-access-token:ghp_SECRET@github.com/acme/app.git/'");
    };

    await expect(service.resyncRepo('w1', 'r1')).rejects.toThrow(
      /^unable to access 'https:\/\/github\.com\/acme\/app\.git\/'$/,
    );
    expect(synced).toHaveLength(0);
    expect(enqueued).toHaveLength(0);
  });

  it('resolves when enqueueing the index job fails', async () => {
    const { service, synced } = makeService({
      enqueue: async () => {
        throw new Error('db down');
      },
    });

    await expect(service.resyncRepo('w1', 'r1')).resolves.toBeUndefined();
    expect(synced).toEqual(['r1']);
  });
});
