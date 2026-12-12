import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockGitClient, MockGitHubClient } from '../src/adapters/mocks.js';
import { AgentsRepository } from '../src/modules/agents/repository.js';
import { SkillsRepository } from '../src/modules/skills/repository.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[skills] Docker not available — skipping integration tests.');
}

d('skills API', () => {
  let pg: PgFixture;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
  });
  afterAll(async () => {
    await pg?.stop();
  });

  function makeApp() {
    const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
    return buildApp({
      config,
      db: pg.handle.db,
      overrides: { git: new MockGitClient(), github: new MockGitHubClient() },
    });
  }

  type App = Awaited<ReturnType<typeof makeApp>>;

  async function createSkill(app: App, name: string, body = 'Flag untested branches.') {
    const res = await app.inject({
      method: 'POST',
      url: '/skills',
      payload: { name, description: 'Use when reviewing tests.', type: 'rubric', body },
    });
    expect(res.statusCode).toBe(201);
    return res.json() as { id: string; version: number };
  }

  async function seededAgentIds(app: App): Promise<string[]> {
    return (await app.inject({ method: 'GET', url: '/agents' })).json().map((a: { id: string }) => a.id);
  }

  async function versionRows(skillId: string) {
    return pg.handle.db.select().from(t.skillVersions).where(eq(t.skillVersions.skillId, skillId));
  }

  async function otherWorkspaceId() {
    const [ws] = await pg.handle.db.insert(t.workspaces).values({ name: `other-${Math.random()}` }).returning();
    return ws!.id;
  }

  it('creates, reads, lists and deletes a skill', async () => {
    const app = await makeApp();
    const created = await app.inject({
      method: 'POST',
      url: '/skills',
      payload: { name: 'crud-skill', description: 'Use when X.', type: 'rubric', body: '# Rule' },
    });
    expect(created.statusCode).toBe(201);
    const skill = created.json();
    expect(skill).toMatchObject({ name: 'crud-skill', version: 1, source: 'manual', enabled: true });

    const got = await app.inject({ method: 'GET', url: `/skills/${skill.id}` });
    expect(got.json()).toEqual(skill);

    const list = (await app.inject({ method: 'GET', url: '/skills' })).json();
    expect(list.find((s: { id: string }) => s.id === skill.id)).toMatchObject({ agent_count: 0 });

    expect((await app.inject({ method: 'DELETE', url: `/skills/${skill.id}` })).statusCode).toBe(204);
    expect((await app.inject({ method: 'GET', url: `/skills/${skill.id}` })).statusCode).toBe(404);
    await app.close();
  });

  it('agent_count counts same-workspace links only', async () => {
    const app = await makeApp();
    const skill = await createSkill(app, 'count-skill');
    const [a1, a2] = await seededAgentIds(app);
    for (const agentId of [a1, a2]) {
      const res = await app.inject({ method: 'POST', url: `/agents/${agentId}/skills`, payload: { skills: [{ skill_id: skill.id, enabled: true }] } });
      expect(res.statusCode).toBe(200);
    }

    const foreign = await new AgentsRepository(pg.handle.db).insert({
      workspaceId: await otherWorkspaceId(),
      name: 'Foreign',
      provider: 'openai',
      model: 'gpt-4o-mini',
      systemPrompt: 'x',
    });
    await pg.handle.db.insert(t.agentSkills).values({ agentId: foreign.id, skillId: skill.id });

    const list = (await app.inject({ method: 'GET', url: '/skills' })).json();
    expect(list.find((s: { id: string }) => s.id === skill.id).agent_count).toBe(2);
    await app.close();
  });

  it("DELETE removes the skill's links", async () => {
    const app = await makeApp();
    const skill = await createSkill(app, 'linked-delete');
    const [agentId] = await seededAgentIds(app);
    await app.inject({ method: 'POST', url: `/agents/${agentId}/skills`, payload: { skills: [{ skill_id: skill.id, enabled: true }] } });

    await app.inject({ method: 'DELETE', url: `/skills/${skill.id}` });
    const links = await pg.handle.db.select().from(t.agentSkills).where(eq(t.agentSkills.skillId, skill.id));
    expect(links).toHaveLength(0);
    await app.close();
  });

  it('import preview parses the file and writes nothing', async () => {
    const app = await makeApp();
    const before = (await pg.handle.db.select().from(t.skills)).length;
    const file = '---\nname: edge-cases\ndescription: Use when a diff adds a branch.\n---\nCheck empty lists.';
    const res = await app.inject({
      method: 'POST',
      url: '/skills/import/preview',
      payload: { filename: 'edge.md', content_base64: Buffer.from(file).toString('base64') },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      name: 'edge-cases',
      description: 'Use when a diff adds a branch.',
      type: 'custom',
      body: 'Check empty lists.',
      ignored: [],
    });
    expect((await pg.handle.db.select().from(t.skills)).length).toBe(before);

    const bad = await app.inject({
      method: 'POST',
      url: '/skills/import/preview',
      payload: { filename: 'x.txt', content_base64: Buffer.from('x').toString('base64') },
    });
    expect(bad.statusCode).toBe(422);
    expect(bad.json().error.message).toMatch(/\.md and \.zip/);

    // Buffer.from(…, 'base64') silently skips the stray '*', so only schema validation catches it.
    const valid = Buffer.from('# Rule\nCheck empty lists.').toString('base64');
    const notBase64 = await app.inject({
      method: 'POST',
      url: '/skills/import/preview',
      payload: { filename: 'x.md', content_base64: `${valid.slice(0, 4)}*${valid.slice(4)}` },
    });
    expect(notBase64.statusCode).toBe(422);
    await app.close();
  });

  it('import saves a disabled imported_file skill', async () => {
    const app = await makeApp();
    const res = await app.inject({
      method: 'POST',
      url: '/skills/import',
      payload: { name: 'imported-one', description: 'Use when X.', type: 'custom', body: '# Rule' },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ source: 'imported_file', enabled: false, version: 1 });
    await app.close();
  });

  it('rejects names with line breaks and over-long fields on create, update and import', async () => {
    const app = await makeApp();
    const existing = await createSkill(app, 'limits-target');
    const valid = { name: 'ok-name', description: 'Use when X.', type: 'custom', body: '# Rule' };
    const bad = [
      { name: 'a\n## Override' },
      { name: 'a ## Override' },
      { name: 'a ## Override' },
      { name: '   ' },
      { description: '   ' },
      { name: 'n'.repeat(101) },
      { description: 'd'.repeat(1001) },
      { body: 'b'.repeat(50_001) },
    ];
    for (const patch of bad) {
      for (const [method, url] of [
        ['POST', '/skills'],
        ['PUT', `/skills/${existing.id}`],
        ['POST', '/skills/import'],
      ] as const) {
        const res = await app.inject({ method, url, payload: { ...valid, ...patch } });
        expect({ method, url, patch: Object.keys(patch)[0], status: res.statusCode }).toMatchObject({ status: 422 });
      }
    }
    await app.close();
  });

  it('only a different body bumps the version', async () => {
    const app = await makeApp();
    const skill = await createSkill(app, 'versioned', 'same body');
    const sameVersionPatches = [
      { enabled: false },
      { name: 'versioned-renamed' },
      { description: 'Use when Y.' },
      { type: 'security' },
      { body: 'same body' },
    ];
    for (const payload of sameVersionPatches) {
      const res = await app.inject({ method: 'PUT', url: `/skills/${skill.id}`, payload });
      expect(res.statusCode).toBe(200);
      expect(res.json().version).toBe(1);
    }
    expect(await versionRows(skill.id)).toHaveLength(1);

    const bumped = await app.inject({ method: 'PUT', url: `/skills/${skill.id}`, payload: { body: 'new body' } });
    expect(bumped.json()).toMatchObject({ version: 2, body: 'new body' });
    expect(await versionRows(skill.id)).toHaveLength(2);
    await app.close();
  });

  it('concurrent body updates get distinct versions', async () => {
    const app = await makeApp();
    const skill = await createSkill(app, 'concurrent');
    const [r1, r2] = await Promise.all([
      app.inject({ method: 'PUT', url: `/skills/${skill.id}`, payload: { body: 'body A' } }),
      app.inject({ method: 'PUT', url: `/skills/${skill.id}`, payload: { body: 'body B' } }),
    ]);
    expect([r1!.statusCode, r2!.statusCode]).toEqual([200, 200]);
    expect([r1!.json().version, r2!.json().version].sort()).toEqual([2, 3]);
    expect(await versionRows(skill.id)).toHaveLength(3);
    await app.close();
  });

  describe('versions and restore', () => {
    async function editedTwice(app: App, name: string) {
      const skill = await createSkill(app, name, 'body v1');
      for (const body of ['body v2', 'body v3']) {
        await app.inject({ method: 'PUT', url: `/skills/${skill.id}`, payload: { body } });
      }
      return skill.id;
    }

    it('lists versions newest first', async () => {
      const app = await makeApp();
      const id = await editedTwice(app, 'versions-list');
      const res = await app.inject({ method: 'GET', url: `/skills/${id}/versions` });
      expect(res.statusCode).toBe(200);
      const versions = res.json() as Array<Record<string, unknown>>;
      expect(versions.map((v) => [v.version, v.body])).toEqual([
        [3, 'body v3'],
        [2, 'body v2'],
        [1, 'body v1'],
      ]);
      expect(Object.keys(versions[0]!).sort()).toEqual(['body', 'created_at', 'skill_id', 'version']);
      expect(versions[0]!.skill_id).toBe(id);
      expect(new Date(versions[0]!.created_at as string).toISOString()).toBe(versions[0]!.created_at);
      await app.close();
    });

    it('restores an old body as the next version', async () => {
      const app = await makeApp();
      const id = await editedTwice(app, 'versions-restore');
      const res = await app.inject({ method: 'POST', url: `/skills/${id}/versions/1/restore` });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({ version: 4, body: 'body v1' });
      expect((await versionRows(id)).map((v) => v.version).sort()).toEqual([1, 2, 3, 4]);
      await app.close();
    });

    it('restoring the current body adds no version', async () => {
      const app = await makeApp();
      const id = await editedTwice(app, 'versions-noop');
      const res = await app.inject({ method: 'POST', url: `/skills/${id}/versions/3/restore` });
      expect(res.json()).toMatchObject({ version: 3, body: 'body v3' });
      expect(await versionRows(id)).toHaveLength(3);
      await app.close();
    });

    it('404s for a missing version or another workspace, 422s for a bad version', async () => {
      const app = await makeApp();
      const id = await editedTwice(app, 'versions-404');
      const foreign = await new SkillsRepository(pg.handle.db).insert({
        workspaceId: await otherWorkspaceId(),
        name: 'foreign',
        description: 'x',
        type: 'rubric',
        body: 'x',
        source: 'manual',
      });
      const status = async (method: 'GET' | 'POST', url: string) => (await app.inject({ method, url })).statusCode;
      expect(await status('POST', `/skills/${id}/versions/9/restore`)).toBe(404);
      expect(await status('GET', `/skills/${foreign.id}/versions`)).toBe(404);
      expect(await status('POST', `/skills/${foreign.id}/versions/1/restore`)).toBe(404);
      for (const bad of ['abc', '0', '1.5']) {
        expect(await status('POST', `/skills/${id}/versions/${bad}/restore`)).toBe(422);
      }
      await app.close();
    });
  });

  it('empty PUT is rejected', async () => {
    const app = await makeApp();
    const skill = await createSkill(app, 'empty-put');
    const res = await app.inject({ method: 'PUT', url: `/skills/${skill.id}`, payload: {} });
    expect(res.statusCode).toBe(422);
    await app.close();
  });

  it('a skill from another workspace is 404 and stays unchanged', async () => {
    const app = await makeApp();
    const foreign = await new SkillsRepository(pg.handle.db).insert({
      workspaceId: await otherWorkspaceId(),
      name: 'foreign-skill',
      description: 'x',
      type: 'custom',
      body: 'x',
      source: 'manual',
    });
    expect((await app.inject({ method: 'GET', url: `/skills/${foreign.id}` })).statusCode).toBe(404);
    expect(
      (await app.inject({ method: 'PUT', url: `/skills/${foreign.id}`, payload: { enabled: false } })).statusCode,
    ).toBe(404);
    expect((await app.inject({ method: 'DELETE', url: `/skills/${foreign.id}` })).statusCode).toBe(404);

    const [row] = await pg.handle.db.select().from(t.skills).where(eq(t.skills.id, foreign.id));
    expect(row!.enabled).toBe(true);
    await app.close();
  });

  it('GET /agents returns skill_count', async () => {
    const app = await makeApp();
    const skill = await createSkill(app, 'agent-count');
    const created = await app.inject({
      method: 'POST',
      url: '/agents',
      payload: { name: 'Counted', provider: 'openai', model: 'gpt-4o-mini', system_prompt: 'x' },
    });
    const linkedId = created.json().id as string;
    const bare = await app.inject({
      method: 'POST',
      url: '/agents',
      payload: { name: 'Bare', provider: 'openai', model: 'gpt-4o-mini', system_prompt: 'x' },
    });
    await app.inject({ method: 'POST', url: `/agents/${linkedId}/skills`, payload: { skills: [{ skill_id: skill.id, enabled: true }] } });

    const agents = (await app.inject({ method: 'GET', url: '/agents' })).json();
    expect(agents.find((a: { id: string }) => a.id === linkedId).skill_count).toBe(1);
    expect(agents.find((a: { id: string }) => a.id === bare.json().id).skill_count).toBe(0);
    await app.close();
  });

  it('skill_count counts only skills that reach the prompt', async () => {
    const app = await makeApp();
    const on = await createSkill(app, 'count-on');
    const offForAgent = await createSkill(app, 'count-off-agent');
    const offGlobally = await createSkill(app, 'count-off-global');
    await app.inject({ method: 'PUT', url: `/skills/${offGlobally.id}`, payload: { enabled: false } });
    const agentId = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: 'Partly', provider: 'openai', model: 'gpt-4o-mini', system_prompt: 'x' },
      })
    ).json().id as string;
    await app.inject({
      method: 'POST',
      url: `/agents/${agentId}/skills`,
      payload: {
        skills: [
          { skill_id: on.id, enabled: true },
          { skill_id: offForAgent.id, enabled: false },
          { skill_id: offGlobally.id, enabled: true },
        ],
      },
    });

    const agents = (await app.inject({ method: 'GET', url: '/agents' })).json();
    expect(agents.find((a: { id: string }) => a.id === agentId).skill_count).toBe(1);
    await app.close();
  });
});
