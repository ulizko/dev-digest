import { and, asc, count, eq } from 'drizzle-orm';
import { union, type PgColumn, type PgTable } from 'drizzle-orm/pg-core';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';

type DocumentsTable = PgTable & { repoId: PgColumn; path: PgColumn; order: PgColumn };

/** An enabled link to an enabled skill of the agent's own workspace. */
const activeSkill = and(
  eq(t.skills.id, t.agentSkills.skillId),
  eq(t.skills.workspaceId, t.agents.workspaceId),
  eq(t.skills.enabled, true),
  eq(t.agentSkills.enabled, true),
);

/** The documents of one kind of owner: rows of `documents`, serialized on the owner's `parent` row. */
class DocumentsRepository {
  constructor(
    protected db: Db,
    private parent: PgTable & { id: PgColumn },
    private documents: DocumentsTable,
    private owner: PgColumn,
    private ownerKey: 'agentId' | 'skillId',
  ) {}

  async paths(ownerId: string, repoId: string, db: Pick<Db, 'select'> = this.db): Promise<string[]> {
    const rows = await db
      .select({ path: this.documents.path })
      .from(this.documents)
      .where(and(eq(this.owner, ownerId), eq(this.documents.repoId, repoId)))
      .orderBy(asc(this.documents.order));
    return rows.map((row) => row.path as string);
  }

  /**
   * Replaces the whole set. A path in `unusable` is allowed only while it is still
   * stored; otherwise nothing is written and that path is returned.
   */
  async replace(ownerId: string, repoId: string, paths: string[], unusable: string[]): Promise<string | null> {
    return this.db.transaction(async (tx) => {
      // Concurrent saves would merge or hit the primary key without the parent row lock.
      await tx.select({ id: this.parent.id }).from(this.parent).where(eq(this.parent.id, ownerId)).for('update');
      const stored = new Set(await this.paths(ownerId, repoId, tx));
      const added = unusable.find((path) => !stored.has(path));
      if (added !== undefined) return added;

      await tx.delete(this.documents).where(and(eq(this.owner, ownerId), eq(this.documents.repoId, repoId)));
      if (paths.length > 0) {
        await tx
          .insert(this.documents)
          .values(paths.map((path, order) => ({ [this.ownerKey]: ownerId, repoId, path, order })));
      }
      return null;
    });
  }
}

export class AgentDocumentsRepository extends DocumentsRepository {
  constructor(db: Db) {
    super(db, t.agents, t.agentDocuments, t.agentDocuments.agentId, 'agentId');
  }

  /** Documents of the agent's active skills: by skill link order, then the skill's own order. */
  async inherited(agentId: string, repoId: string): Promise<{ path: string; skillId: string; skillName: string }[]> {
    return this.db
      .select({ path: t.skillDocuments.path, skillId: t.skills.id, skillName: t.skills.name })
      .from(t.agentSkills)
      .innerJoin(t.agents, eq(t.agents.id, t.agentSkills.agentId))
      .innerJoin(t.skills, activeSkill)
      .innerJoin(t.skillDocuments, eq(t.skillDocuments.skillId, t.skills.id))
      .where(and(eq(t.agentSkills.agentId, agentId), eq(t.skillDocuments.repoId, repoId)))
      // Skills with equal link order must not interleave.
      .orderBy(asc(t.agentSkills.order), asc(t.skills.id), asc(t.skillDocuments.order));
  }

  /** Number of agents per path, own or inherited; disabled agents included. */
  async agentCounts(repoId: string): Promise<Map<string, number>> {
    const own = this.db
      .select({ agentId: t.agentDocuments.agentId, path: t.agentDocuments.path })
      .from(t.agentDocuments)
      .where(eq(t.agentDocuments.repoId, repoId));
    const inherited = this.db
      .select({ agentId: t.agentSkills.agentId, path: t.skillDocuments.path })
      .from(t.agentSkills)
      .innerJoin(t.agents, eq(t.agents.id, t.agentSkills.agentId))
      .innerJoin(t.skills, activeSkill)
      .innerJoin(t.skillDocuments, eq(t.skillDocuments.skillId, t.skills.id))
      .where(eq(t.skillDocuments.repoId, repoId));
    // `union` keeps each (agent, path) pair once.
    const pairs = union(own, inherited).as('pairs');
    const rows = await this.db
      .select({ path: pairs.path, agents: count() })
      .from(pairs)
      .groupBy(pairs.path);
    return new Map(rows.map((row) => [row.path, row.agents]));
  }
}

export class SkillDocumentsRepository extends DocumentsRepository {
  constructor(db: Db) {
    super(db, t.skills, t.skillDocuments, t.skillDocuments.skillId, 'skillId');
  }
}
