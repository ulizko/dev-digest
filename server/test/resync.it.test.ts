import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, mkdir, writeFile, rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { CloneOptions, RepoRef } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockGitHubClient } from '../src/adapters/mocks.js';
import { SimpleGitClient } from '../src/adapters/git/simple-git.js';
import { RepoService } from '../src/modules/repos/service.js';
import { REFRESH_JOB_KIND } from '../src/modules/repo-intel/constants.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const run = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();

async function commit(repo: string, path: string): Promise<void> {
  await mkdir(dirname(join(repo, path)), { recursive: true });
  await writeFile(join(repo, path), `${path}\n`);
  run(repo, 'add', '-A');
  run(repo, 'commit', '-q', '-m', path);
}

/** The clone job builds a github.com URL; point it at a local upstream instead. */
class LocalUpstreamGit extends SimpleGitClient {
  readonly upstreams = new Map<string, string>();
  override clone(repo: RepoRef, _url: string, opts?: CloneOptions) {
    return super.clone(repo, pathToFileURL(this.upstreams.get(repo.name)!).href, opts);
  }
}

d('POST /repos/:id/resync', () => {
  let pg: PgFixture;
  let work: string;
  let app: FastifyInstance;
  let git: LocalUpstreamGit;
  let workspaceId: string;
  let n = 0;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [seeded] = await pg.handle.db.select().from(t.repos);
    workspaceId = seeded!.workspaceId;
    work = await mkdtemp(join(tmpdir(), 'dd-resync-'));
    git = new LocalUpstreamGit(join(work, 'clones'));
    app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: { git, github: new MockGitHubClient() },
    });
  });
  afterAll(async () => {
    await app?.container.jobs.onIdle();
    await app?.close();
    await pg?.stop();
    if (work) await rm(work, { recursive: true, force: true });
  });

  async function insertRepo(name: string, workspace = workspaceId) {
    const [row] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId: workspace, owner: 'local', name, fullName: `local/${name}` })
      .returning();
    return row!;
  }

  /** An upstream with one document, registered and cloned by the real clone job. */
  async function clonedRepo(branch = 'main', other?: string) {
    const name = `repo-${++n}`;
    const upstream = join(work, name);
    await mkdir(upstream);
    run(upstream, 'init', '-q', '-b', branch);
    run(upstream, 'config', 'user.email', 't@example.com');
    run(upstream, 'config', 'user.name', 't');
    await commit(upstream, 'docs/first.md');
    if (other) {
      run(upstream, 'checkout', '-q', '-b', other);
      await commit(upstream, 'docs/elsewhere.md');
      run(upstream, 'checkout', '-q', branch);
    }
    git.upstreams.set(name, upstream);
    const { id } = await insertRepo(name);
    await new RepoService(app.container).runCloneJob({ repoId: id, owner: 'local', name, url: '' });
    await app.container.jobs.onIdle();
    return { id, name, upstream, ref: { owner: 'local', name } };
  }

  const lastSynced = async (id: string) => {
    const [row] = await pg.handle.db.select().from(t.repos).where(eq(t.repos.id, id));
    return row!.lastSyncedAt?.getTime() ?? null;
  };

  const post = (url: string) => app.inject({ method: 'POST', url });
  const get = (url: string) => app.inject({ method: 'GET', url });

  async function resync(id: string) {
    const started = await post(`/repos/${id}/resync`);
    expect(started.statusCode).toBe(202);
    expect(started.json()).toMatchObject({ state: 'running' });
    await app.container.jobs.onIdle();
    return (await get(`/repos/${id}/resync/${started.json().id}`)).json();
  }

  it.each([
    { layout: 'main', branch: 'main', other: undefined },
    { layout: 'develop only', branch: 'develop', other: undefined },
    { layout: 'develop next to main', branch: 'develop', other: 'main' },
  ])('brings a new document into the clone: $layout', async ({ branch, other }) => {
    const repo = await clonedRepo(branch, other);
    await commit(repo.upstream, 'docs/new.md');

    expect(await resync(repo.id)).toMatchObject({ state: 'updated' });
    expect((await git.listFiles(repo.ref))?.sort()).toEqual(['docs/first.md', 'docs/new.md']);
  });

  it('a first clone sets the last sync time', async () => {
    const repo = await clonedRepo();
    expect(await lastSynced(repo.id)).not.toBeNull();
  });

  it('a resync moves the time without new commits and when indexing fails', async () => {
    const repo = await clonedRepo();
    const before = (await lastSynced(repo.id))!;
    app.container.jobs.register(REFRESH_JOB_KIND, async () => {
      throw new Error('indexer broke');
    });

    expect(await resync(repo.id)).toMatchObject({ state: 'updated' });
    expect(await lastSynced(repo.id)).toBeGreaterThan(before);
  });

  it('a PR sync and /refresh do not move the time', async () => {
    const repo = await clonedRepo();
    const before = await lastSynced(repo.id);

    expect((await post(`/repos/${repo.id}/poll`)).statusCode).toBe(200);
    expect((await post(`/repos/${repo.id}/refresh`)).statusCode).toBeLessThan(300);
    await app.container.jobs.onIdle();

    expect(await lastSynced(repo.id)).toBe(before);
  });

  it('an unreachable remote ends as not_updated with a reason', async () => {
    const repo = await clonedRepo();
    const before = await lastSynced(repo.id);
    await rename(repo.upstream, `${repo.upstream}-gone`);

    const outcome = await resync(repo.id);

    expect(outcome.state).toBe('not_updated');
    expect(outcome.reason).toBeTruthy();
    expect(await lastSynced(repo.id)).toBe(before);
  });

  it('answers not_updated when the job cannot be enqueued', async () => {
    const repo = await clonedRepo();
    vi.spyOn(app.container.jobs, 'enqueue').mockRejectedValueOnce(new Error('db down'));

    const res = await post(`/repos/${repo.id}/resync`);

    expect(res.statusCode).toBe(202);
    expect(res.json()).toEqual({ state: 'not_updated', reason: 'The resync could not be started' });
  });

  it('answers not_updated without a clone', async () => {
    const { id } = await insertRepo('never-cloned');

    const res = await post(`/repos/${id}/resync`);

    expect(res.json()).toEqual({ state: 'not_updated', reason: 'The repository is not cloned' });
  });

  it("404s for another workspace and for another repo's job id", async () => {
    const mine = await clonedRepo();
    const other = await clonedRepo();
    const jobId = (await post(`/repos/${mine.id}/resync`)).json().id;
    await app.container.jobs.onIdle();
    const [workspace] = await pg.handle.db
      .insert(t.workspaces)
      .values({ name: `other-${randomUUID()}` })
      .returning();
    const foreign = await insertRepo('foreign', workspace!.id);

    expect((await get(`/repos/${other.id}/resync/${jobId}`)).statusCode).toBe(404);
    expect((await post(`/repos/${foreign.id}/resync`)).statusCode).toBe(404);
    expect((await get(`/repos/${foreign.id}/resync/${jobId}`)).statusCode).toBe(404);
  });
});
