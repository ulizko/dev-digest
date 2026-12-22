import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, mkdir, writeFile, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { SimpleGitClient } from '../src/adapters/git/simple-git.js';
import { AgentDocumentsRepository } from '../src/modules/project-context/repository.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const run = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();

d('agent documents', () => {
  let pg: PgFixture;
  let work: string;
  let app: FastifyInstance;
  let attachments: AgentDocumentsRepository;
  let git: SimpleGitClient;
  let workspaceId: string;

  async function cloneWith(
    name: string,
    files: Record<string, string>,
    links: Record<string, string> = {},
    workspace = workspaceId,
  ): Promise<string> {
    const dir = git.clonePathFor({ owner: 'local', name });
    await mkdir(dir, { recursive: true });
    for (const [path, text] of Object.entries(files)) {
      await mkdir(dirname(join(dir, path)), { recursive: true });
      await writeFile(join(dir, path), text);
    }
    for (const [path, target] of Object.entries(links)) await symlink(target, join(dir, path));
    run(dir, 'init', '-q', '-b', 'main');
    run(dir, 'add', '-A');
    run(dir, '-c', 'user.email=t@example.com', '-c', 'user.name=t', 'commit', '-q', '-m', 'init');
    const [row] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId: workspace, owner: 'local', name, fullName: `local/${name}`, clonePath: dir })
      .returning();
    return row!.id;
  }

  async function insertAgent(name: string, workspace = workspaceId): Promise<string> {
    const [row] = await pg.handle.db
      .insert(t.agents)
      .values({ workspaceId: workspace, name, provider: 'openai', model: 'm', systemPrompt: 's' })
      .returning();
    return row!.id;
  }

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [seeded] = await pg.handle.db.select().from(t.repos);
    workspaceId = seeded!.workspaceId;
    work = await mkdtemp(join(tmpdir(), 'dd-agent-documents-it-'));
    git = new SimpleGitClient(join(work, 'clones'));
    attachments = new AgentDocumentsRepository(pg.handle.db);
    app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: { git },
    });
  });

  afterAll(async () => {
    await app?.close();
    await pg?.stop();
    if (work) await rm(work, { recursive: true, force: true });
  });

  const counts = async (repoId: string) => {
    const res = await app.inject({ method: 'GET', url: `/repos/${repoId}/context` });
    return Object.fromEntries(
      res.json().documents.map((doc: { path: string; agent_count: number }) => [doc.path, doc.agent_count]),
    );
  };

  it('counts the agents of each document and forgets a deleted agent', async () => {
    const repoId = await cloneWith('counts', { 'docs/none.md': 'a', 'docs/one.md': 'b', 'docs/two.md': 'c' });
    const first = await insertAgent('first');
    const second = await insertAgent('second');
    await attachments.replace(first, repoId, ['docs/two.md', 'docs/one.md'], []);
    await attachments.replace(second, repoId, ['docs/two.md'], []);

    expect(await counts(repoId)).toEqual({ 'docs/none.md': 0, 'docs/one.md': 1, 'docs/two.md': 2 });

    expect((await app.inject({ method: 'DELETE', url: `/agents/${first}` })).statusCode).toBeLessThan(300);
    expect(await counts(repoId)).toEqual({ 'docs/none.md': 0, 'docs/one.md': 0, 'docs/two.md': 1 });
  });

  it('removes the attachments of a deleted repository', async () => {
    const repoId = await cloneWith('deleted', { 'docs/a.md': 'a' });
    const agentId = await insertAgent('kept');
    await attachments.replace(agentId, repoId, ['docs/a.md'], []);

    await pg.handle.db.delete(t.repos).where(eq(t.repos.id, repoId));

    expect(
      await pg.handle.db.select().from(t.agentDocuments).where(eq(t.agentDocuments.repoId, repoId)),
    ).toEqual([]);
  });

  const url = (agentId: string) => `/agents/${agentId}/documents`;
  const read = (agentId: string, repoId: string) =>
    app.inject({ method: 'GET', url: `${url(agentId)}?repo_id=${repoId}` });
  const save = (agentId: string, repoId: string, paths: string[]) =>
    app.inject({ method: 'PUT', url: url(agentId), payload: { repo_id: repoId, paths } });
  const stored = (agentId: string, repoId: string) => attachments.paths(agentId, repoId);
  const insertRows = (agentId: string, repoId: string, paths: string[]) =>
    pg.handle.db
      .insert(t.agentDocuments)
      .values(paths.map((path, order) => ({ agentId, repoId, path, order })));

  it('stores the set and its order and leaves the agent version alone', async () => {
    const repoId = await cloneWith('order', { 'docs/a.md': 'aaaa', 'specs/b.md': '' });
    const agentId = await insertAgent('order');
    const history = () => app.inject({ method: 'GET', url: `/agents/${agentId}/versions` });
    const before = (await history()).json();

    const expected = {
      attachments: [
        { path: 'specs/b.md', state: 'usable', tokens: 0 },
        { path: 'docs/a.md', state: 'usable', tokens: 1 },
      ],
    };
    const saved = await save(agentId, repoId, ['specs/b.md', 'docs/a.md']);
    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toEqual(expected);
    expect((await read(agentId, repoId)).json()).toEqual(expected);

    await save(agentId, repoId, ['docs/a.md', 'specs/b.md']);
    expect(await stored(agentId, repoId)).toEqual(['docs/a.md', 'specs/b.md']);
    await save(agentId, repoId, []);
    expect((await read(agentId, repoId)).json()).toEqual({ attachments: [] });

    const [agent] = await pg.handle.db.select().from(t.agents).where(eq(t.agents.id, agentId));
    expect(agent!.version).toBe(1);
    expect((await history()).json()).toEqual(before);
  });

  it('reports each reason for an unusable stored attachment', async () => {
    const repoId = await cloneWith(
      'reasons',
      { 'docs/a.md': 'a', 'docs/big.md': 'x'.repeat(50_001), 'README.md': 'r' },
      { 'docs/link.md': 'a.md' },
    );
    const agentId = await insertAgent('reasons');
    await insertRows(agentId, repoId, ['docs/gone.md', 'docs/big.md', 'README.md', 'docs/link.md']);

    expect((await read(agentId, repoId)).json().attachments).toEqual([
      { path: 'docs/gone.md', state: 'unusable', reason: 'not_found' },
      { path: 'docs/big.md', state: 'unusable', reason: 'too_large' },
      { path: 'README.md', state: 'unusable', reason: 'outside_folders' },
      { path: 'docs/link.md', state: 'unusable', reason: 'link_or_outside' },
    ]);

    const [bare] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId, owner: 'local', name: 'bare', fullName: 'local/bare' })
      .returning();
    await insertRows(agentId, bare!.id, ['docs/a.md']);
    expect((await read(agentId, bare!.id)).json().attachments).toEqual([
      { path: 'docs/a.md', state: 'unusable', reason: 'not_cloned' },
    ]);
  });

  it('rejects a save and keeps the stored set', async () => {
    const many = Array.from({ length: 21 }, (_, i) => `docs/${i}.md`);
    const repoId = await cloneWith(
      'rejects',
      {
        ...Object.fromEntries(many.map((path) => [path, 'x'])),
        'specs/a.md': 'a',
        'docs/big.md': 'x'.repeat(50_001),
        'README.md': 'r',
      },
      { 'docs/link.md': '0.md' },
    );
    const agentId = await insertAgent('rejects');
    await save(agentId, repoId, ['specs/a.md']);

    const refused = [
      many,
      ['docs/0.md', 'docs/0.md'],
      ['specs/a.md', 'docs/../specs/a.md'],
      ['docs/gone.md'],
      ['docs/big.md'],
      ['README.md'],
      ['docs/link.md'],
    ];
    for (const paths of refused) {
      expect((await save(agentId, repoId, paths)).statusCode, paths[paths.length - 1]).toBe(422);
      expect(await stored(agentId, repoId)).toEqual(['specs/a.md']);
    }
    expect((await save(agentId, repoId, ['docs/big.md'])).json().error.message).toBe(
      'Cannot attach docs/big.md: longer than 50,000 characters',
    );
    const tooLong = await save(agentId, repoId, [`docs/${'a/'.repeat(2048)}a.md`]);
    expect(tooLong.statusCode).toBe(422);
    expect(tooLong.json().error.message).not.toContain('Cannot attach');
    expect((await save(agentId, repoId, many.slice(1))).statusCode).toBe(200);
  });

  it('saves other changes while a stored attachment is unusable', async () => {
    const repoId = await cloneWith('kept', { 'docs/a.md': 'a' });
    const agentId = await insertAgent('kept-unusable');
    await insertRows(agentId, repoId, ['docs/gone.md']);

    const res = await save(agentId, repoId, ['docs/a.md', 'docs/gone.md']);

    expect(res.statusCode).toBe(200);
    expect(await stored(agentId, repoId)).toEqual(['docs/a.md', 'docs/gone.md']);
  });

  it('writes nothing when an unusable path is no longer stored', async () => {
    const repoId = await cloneWith('stale', { 'docs/a.md': 'a' });
    const agentId = await insertAgent('stale');
    await attachments.replace(agentId, repoId, ['docs/a.md'], []);

    expect(await attachments.replace(agentId, repoId, ['docs/gone.md'], ['docs/gone.md'])).toBe('docs/gone.md');
    expect(await stored(agentId, repoId)).toEqual(['docs/a.md']);
  });

  it('stores one whole set when saves run in parallel', async () => {
    const sets = [
      ['docs/a.md', 'docs/b.md'],
      ['docs/c.md', 'docs/a.md'],
    ];
    const repoId = await cloneWith('parallel', { 'docs/a.md': 'a', 'docs/b.md': 'b', 'docs/c.md': 'c' });
    const agentId = await insertAgent('parallel');

    for (let i = 0; i < 5; i++) {
      const results = await Promise.all(sets.map((paths) => save(agentId, repoId, paths)));
      expect(results.map((res) => res.statusCode)).toEqual([200, 200]);
      expect(sets).toContainEqual(await stored(agentId, repoId));
    }
  });

  it('answers 404 for an agent or a repository of another workspace', async () => {
    const [other] = await pg.handle.db
      .insert(t.workspaces)
      .values({ name: `other-${randomUUID()}` })
      .returning();
    const repoId = await cloneWith('mine', { 'docs/a.md': 'a' });
    const foreignRepo = await cloneWith('theirs', { 'docs/a.md': 'a' }, {}, other!.id);
    const agentId = await insertAgent('mine');
    const foreignAgent = await insertAgent('theirs', other!.id);

    for (const [agent, repo] of [
      [foreignAgent, repoId],
      [agentId, foreignRepo],
    ] as const) {
      expect((await read(agent, repo)).statusCode).toBe(404);
      expect((await save(agent, repo, ['docs/a.md'])).statusCode).toBe(404);
      expect(await stored(agent, repo)).toEqual([]);
    }
  });
});
