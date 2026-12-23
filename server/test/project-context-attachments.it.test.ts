import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, mkdir, writeFile, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { SimpleGitClient } from '../src/adapters/git/simple-git.js';
import { AgentDocumentsRepository, SkillDocumentsRepository } from '../src/modules/project-context/repository.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const run = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();

d('attached documents', () => {
  let pg: PgFixture;
  let work: string;
  let app: FastifyInstance;
  let attachments: AgentDocumentsRepository;
  let skillAttachments: SkillDocumentsRepository;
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

  async function insertSkill(name: string, workspace = workspaceId): Promise<string> {
    const [row] = await pg.handle.db
      .insert(t.skills)
      .values({ workspaceId: workspace, name, description: 'd', type: 'custom', source: 'manual', body: 'b' })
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
    skillAttachments = new SkillDocumentsRepository(pg.handle.db);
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

describe.each(['agent', 'skill'] as const)('%s', (owner) => {
  const insertOwner = (name: string, workspace?: string) =>
    owner === 'agent' ? insertAgent(name, workspace) : insertSkill(`${name}-${randomUUID()}`, workspace);
  const repository = () => (owner === 'agent' ? attachments : skillAttachments);
  const answer = (items: unknown[]) =>
    owner === 'agent' ? { attachments: items, inherited: [] } : { attachments: items };
  const clone = (name: string, files: Record<string, string>, links?: Record<string, string>, workspace?: string) =>
    cloneWith(`${owner}-${name}`, files, links, workspace);

  it('removes the attachments of a deleted repository', async () => {
    const repoId = await clone('deleted', { 'docs/a.md': 'a' });
    const ownerId = await insertOwner('kept');
    await repository().replace(ownerId, repoId, ['docs/a.md'], []);

    await pg.handle.db.delete(t.repos).where(eq(t.repos.id, repoId));

    expect(await stored(ownerId, repoId)).toEqual([]);
  });

  const url = (ownerId: string) => `/${owner}s/${ownerId}/documents`;
  const read = (ownerId: string, repoId: string) =>
    app.inject({ method: 'GET', url: `${url(ownerId)}?repo_id=${repoId}` });
  const save = (ownerId: string, repoId: string, paths: string[]) =>
    app.inject({ method: 'PUT', url: url(ownerId), payload: { repo_id: repoId, paths } });
  const stored = (ownerId: string, repoId: string) => repository().paths(ownerId, repoId);
  const insertRows = async (ownerId: string, repoId: string, paths: string[]) => {
    const rows = paths.map((path, order) => ({ repoId, path, order }));
    if (owner === 'agent') {
      await pg.handle.db.insert(t.agentDocuments).values(rows.map((row) => ({ ...row, agentId: ownerId })));
    } else {
      await pg.handle.db.insert(t.skillDocuments).values(rows.map((row) => ({ ...row, skillId: ownerId })));
    }
  };

  it('stores the set and its order and leaves the versions alone', async () => {
    const repoId = await clone('order', { 'docs/a.md': 'aaaa', 'specs/b.md': '' });
    const ownerId = await insertOwner('order');
    const histories = [`/${owner}s/${ownerId}`];
    if (owner === 'skill') {
      const linked = await insertAgent('linked-to-order');
      await pg.handle.db.insert(t.agentSkills).values({ agentId: linked, skillId: ownerId });
      histories.push(`/agents/${linked}`);
    }
    const history = () =>
      Promise.all(
        histories.flatMap((base) => [base, `${base}/versions`]).map(async (path) => {
          const res = await app.inject({ method: 'GET', url: path });
          expect(res.statusCode, path).toBe(200);
          return res.json();
        }),
      );
    const before = await history();

    const expected = answer([
      { path: 'specs/b.md', state: 'usable', tokens: 0 },
      { path: 'docs/a.md', state: 'usable', tokens: 1 },
    ]);
    const saved = await save(ownerId, repoId, ['specs/b.md', 'docs/a.md']);
    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toEqual(expected);
    expect((await read(ownerId, repoId)).json()).toEqual(expected);

    await save(ownerId, repoId, ['docs/a.md', 'specs/b.md']);
    expect(await stored(ownerId, repoId)).toEqual(['docs/a.md', 'specs/b.md']);
    await save(ownerId, repoId, []);
    expect((await read(ownerId, repoId)).json()).toEqual(answer([]));

    expect(await history()).toEqual(before);
  });

  it('reports each reason for an unusable stored attachment', async () => {
    const repoId = await clone(
      'reasons',
      { 'docs/a.md': 'a', 'docs/big.md': 'x'.repeat(50_001), 'README.md': 'r' },
      { 'docs/link.md': 'a.md' },
    );
    const ownerId = await insertOwner('reasons');
    await insertRows(ownerId, repoId, ['docs/gone.md', 'docs/big.md', 'README.md', 'docs/link.md']);

    expect((await read(ownerId, repoId)).json().attachments).toEqual([
      { path: 'docs/gone.md', state: 'unusable', reason: 'not_found' },
      { path: 'docs/big.md', state: 'unusable', reason: 'too_large' },
      { path: 'README.md', state: 'unusable', reason: 'outside_folders' },
      { path: 'docs/link.md', state: 'unusable', reason: 'link_or_outside' },
    ]);

    const [bare] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId, owner: 'local', name: `${owner}-bare`, fullName: `local/${owner}-bare` })
      .returning();
    await insertRows(ownerId, bare!.id, ['docs/a.md']);
    expect((await read(ownerId, bare!.id)).json().attachments).toEqual([
      { path: 'docs/a.md', state: 'unusable', reason: 'not_cloned' },
    ]);
  });

  it('rejects a save and keeps the stored set', async () => {
    const many = Array.from({ length: 21 }, (_, i) => `docs/${i}.md`);
    const repoId = await clone(
      'rejects',
      {
        ...Object.fromEntries(many.map((path) => [path, 'x'])),
        'specs/a.md': 'a',
        'docs/big.md': 'x'.repeat(50_001),
        'README.md': 'r',
      },
      { 'docs/link.md': '0.md' },
    );
    const ownerId = await insertOwner('rejects');
    await save(ownerId, repoId, ['specs/a.md']);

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
      expect((await save(ownerId, repoId, paths)).statusCode, paths[paths.length - 1]).toBe(422);
      expect(await stored(ownerId, repoId)).toEqual(['specs/a.md']);
    }
    expect((await save(ownerId, repoId, ['docs/big.md'])).json().error.message).toBe(
      'Cannot attach docs/big.md: longer than 50,000 characters',
    );
    const tooLong = await save(ownerId, repoId, [`docs/${'a/'.repeat(2048)}a.md`]);
    expect(tooLong.statusCode).toBe(422);
    expect(tooLong.json().error.message).not.toContain('Cannot attach');
    expect((await save(ownerId, repoId, many.slice(1))).statusCode).toBe(200);
  });

  it('saves other changes while a stored attachment is unusable', async () => {
    const repoId = await clone('kept', { 'docs/a.md': 'a' });
    const ownerId = await insertOwner('kept-unusable');
    await insertRows(ownerId, repoId, ['docs/gone.md']);

    const res = await save(ownerId, repoId, ['docs/a.md', 'docs/gone.md']);

    expect(res.statusCode).toBe(200);
    expect(await stored(ownerId, repoId)).toEqual(['docs/a.md', 'docs/gone.md']);
  });

  it('writes nothing when an unusable path is no longer stored', async () => {
    const repoId = await clone('stale', { 'docs/a.md': 'a' });
    const ownerId = await insertOwner('stale');
    await repository().replace(ownerId, repoId, ['docs/a.md'], []);

    expect(await repository().replace(ownerId, repoId, ['docs/gone.md'], ['docs/gone.md'])).toBe('docs/gone.md');
    expect(await stored(ownerId, repoId)).toEqual(['docs/a.md']);
  });

  it('refuses an unusable path detached while the save waits for the owner row', async () => {
    const repoId = await clone('locked', { 'docs/a.md': 'a' });
    const ownerId = await insertOwner('locked');
    await insertRows(ownerId, repoId, ['docs/gone.md']);
    const parent = owner === 'agent' ? t.agents : t.skills;
    const documents = owner === 'agent' ? t.agentDocuments : t.skillDocuments;

    let pending!: ReturnType<typeof save>;
    await pg.handle.db.transaction(async (tx) => {
      await tx.select({ id: parent.id }).from(parent).where(eq(parent.id, ownerId)).for('update');
      pending = save(ownerId, repoId, ['docs/gone.md', 'docs/a.md']).then((res) => res);
      await vi.waitFor(async () => {
        const waiting = await pg.handle.db.execute(
          sql`select 1 from pg_stat_activity where wait_event_type = 'Lock'`,
        );
        expect(waiting).toHaveLength(1);
      });
      await tx.delete(documents).where(eq(documents.repoId, repoId));
    });

    expect((await pending).statusCode).toBe(422);
    expect(await stored(ownerId, repoId)).toEqual([]);
  });

  it('stores one whole set when saves run in parallel', async () => {
    const sets = [
      ['docs/a.md', 'docs/b.md'],
      ['docs/c.md', 'docs/a.md'],
    ];
    const repoId = await clone('parallel', { 'docs/a.md': 'a', 'docs/b.md': 'b', 'docs/c.md': 'c' });
    const ownerId = await insertOwner('parallel');

    for (let i = 0; i < 5; i++) {
      const results = await Promise.all(sets.map((paths) => save(ownerId, repoId, paths)));
      expect(results.map((res) => res.statusCode)).toEqual([200, 200]);
      expect(sets).toContainEqual(await stored(ownerId, repoId));
    }
  });

  it('answers 404 for an owner or a repository of another workspace', async () => {
    const [other] = await pg.handle.db
      .insert(t.workspaces)
      .values({ name: `other-${randomUUID()}` })
      .returning();
    const repoId = await clone('mine', { 'docs/a.md': 'a' });
    const foreignRepo = await clone('theirs', { 'docs/a.md': 'a' }, {}, other!.id);
    const ownerId = await insertOwner('mine');
    const foreignOwner = await insertOwner('theirs', other!.id);

    for (const [id, repo] of [
      [foreignOwner, repoId],
      [ownerId, foreignRepo],
    ] as const) {
      expect((await read(id, repo)).statusCode).toBe(404);
      expect((await save(id, repo, ['docs/a.md'])).statusCode).toBe(404);
      expect(await stored(id, repo)).toEqual([]);
    }
  });
});

describe('inherited from skills', () => {
  const FILES = { 'docs/a.md': 'aaaa', 'docs/b.md': 'b', 'docs/c.md': 'c' };
  const usable = (path: string, skillId: string, name: string) => ({
    path,
    state: 'usable',
    tokens: 1,
    skill_id: skillId,
    skill_name: name,
  });

  async function skillWith(name: string, repoId: string, paths: string[], workspace?: string) {
    const id = await insertSkill(name, workspace);
    await skillAttachments.replace(id, repoId, paths, []);
    return id;
  }
  const link = (agentId: string, skillId: string, order = 0, enabled = true) =>
    pg.handle.db.insert(t.agentSkills).values({ agentId, skillId, order, enabled });
  const url = (agentId: string) => `/agents/${agentId}/documents`;
  const read = async (agentId: string, repoId: string) =>
    (await app.inject({ method: 'GET', url: `${url(agentId)}?repo_id=${repoId}` })).json();
  const save = async (agentId: string, repoId: string, paths: string[]) =>
    (await app.inject({ method: 'PUT', url: url(agentId), payload: { repo_id: repoId, paths } })).json();
  const setSkillEnabled = (id: string, enabled: boolean) =>
    pg.handle.db.update(t.skills).set({ enabled }).where(eq(t.skills.id, id));
  const setLinkEnabled = (id: string, enabled: boolean) =>
    pg.handle.db.update(t.agentSkills).set({ enabled }).where(eq(t.agentSkills.skillId, id));

  it('lists each path once, by link order and then document order, and leaves out own paths', async () => {
    const repoId = await cloneWith('inherited-order', FILES);
    const agentId = await insertAgent('inherits');
    const second = await skillWith('Second', repoId, ['docs/a.md', 'docs/c.md']);
    const first = await skillWith('First', repoId, ['docs/c.md', 'docs/b.md']);
    await link(agentId, second, 1);
    await link(agentId, first, 0);

    const all = [usable('docs/c.md', first, 'First'), usable('docs/b.md', first, 'First'), usable('docs/a.md', second, 'Second')];
    expect(await read(agentId, repoId)).toEqual({ attachments: [], inherited: all });

    expect(await save(agentId, repoId, ['docs/b.md'])).toEqual({
      attachments: [{ path: 'docs/b.md', state: 'usable', tokens: 1 }],
      inherited: [all[0], all[2]],
    });
    expect(await save(agentId, repoId, [])).toEqual({ attachments: [], inherited: all });
  });

  it('gives nothing for a disabled skill, a disabled link or a skill of another workspace', async () => {
    const [other] = await pg.handle.db
      .insert(t.workspaces)
      .values({ name: `other-${randomUUID()}` })
      .returning();
    const repoId = await cloneWith('inherited-off', FILES);
    const agentId = await insertAgent('inherits-off');
    const skillId = await skillWith('Switched', repoId, ['docs/a.md']);
    await link(agentId, skillId);
    await link(agentId, await skillWith('Foreign', repoId, ['docs/b.md'], other!.id), 1);
    const on = [usable('docs/a.md', skillId, 'Switched')];

    expect((await read(agentId, repoId)).inherited).toEqual(on);
    for (const toggle of [setSkillEnabled, setLinkEnabled]) {
      await toggle(skillId, false);
      expect((await read(agentId, repoId)).inherited).toEqual([]);
      await toggle(skillId, true);
      expect((await read(agentId, repoId)).inherited).toEqual(on);
    }
  });

  it('gives an unusable inherited document its reason and skill', async () => {
    const repoId = await cloneWith('inherited-unusable', FILES);
    const agentId = await insertAgent('inherits-unusable');
    const skillId = await insertSkill('Stale');
    await pg.handle.db.insert(t.skillDocuments).values({ skillId, repoId, path: 'docs/gone.md', order: 0 });
    await link(agentId, skillId);

    expect((await read(agentId, repoId)).inherited).toEqual([
      { path: 'docs/gone.md', state: 'unusable', reason: 'not_found', skill_id: skillId, skill_name: 'Stale' },
    ]);
  });

  it('counts each agent once per document, own or inherited', async () => {
    const [other] = await pg.handle.db
      .insert(t.workspaces)
      .values({ name: `other-${randomUUID()}` })
      .returning();
    const repoId = await cloneWith('inherited-counts', FILES);
    const agentId = await insertAgent('counted');
    const count = async () => (await counts(repoId))['docs/a.md'];

    await attachments.replace(agentId, repoId, ['docs/a.md'], []);
    expect(await count()).toBe(1);
    await attachments.replace(agentId, repoId, [], []);

    const one = await skillWith('One', repoId, ['docs/a.md']);
    await link(agentId, one);
    expect(await count()).toBe(1);
    await attachments.replace(agentId, repoId, ['docs/a.md'], []);
    expect(await count()).toBe(1);
    await attachments.replace(agentId, repoId, [], []);
    const two = await skillWith('Two', repoId, ['docs/a.md']);
    await link(agentId, two, 1);
    expect(await count()).toBe(1);

    const disabled = await insertAgent('counted-disabled');
    await pg.handle.db.update(t.agents).set({ enabled: false }).where(eq(t.agents.id, disabled));
    await link(disabled, one);
    expect(await count()).toBe(2);
    await link(await insertAgent('counted-foreign'), await skillWith('Alien', repoId, ['docs/a.md'], other!.id));
    expect(await count()).toBe(2);

    await setSkillEnabled(one, false);
    expect(await count()).toBe(1);
    await setSkillEnabled(one, true);
    await setLinkEnabled(one, false);
    expect(await count()).toBe(1);
    await setLinkEnabled(one, true);

    await pg.handle.db.delete(t.agentSkills).where(eq(t.agentSkills.skillId, two));
    await pg.handle.db.delete(t.agentSkills).where(eq(t.agentSkills.agentId, disabled));
    expect(await count()).toBe(1);
    await pg.handle.db.delete(t.skills).where(eq(t.skills.id, one));
    expect(await count()).toBe(0);
  });
});
});
