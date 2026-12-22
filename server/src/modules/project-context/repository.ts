import { and, asc, count, eq } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';

export class AgentDocumentsRepository {
  constructor(private db: Db) {}

  async paths(agentId: string, repoId: string, db: Pick<Db, 'select'> = this.db): Promise<string[]> {
    const rows = await db
      .select({ path: t.agentDocuments.path })
      .from(t.agentDocuments)
      .where(and(eq(t.agentDocuments.agentId, agentId), eq(t.agentDocuments.repoId, repoId)))
      .orderBy(asc(t.agentDocuments.order));
    return rows.map((row) => row.path);
  }

  /**
   * Replaces the whole set. A path in `unusable` is allowed only while it is still
   * stored; otherwise nothing is written and that path is returned.
   */
  async replace(agentId: string, repoId: string, paths: string[], unusable: string[]): Promise<string | null> {
    return this.db.transaction(async (tx) => {
      // Concurrent saves would merge or hit the primary key without the parent row lock.
      await tx.select({ id: t.agents.id }).from(t.agents).where(eq(t.agents.id, agentId)).for('update');
      const stored = new Set(await this.paths(agentId, repoId, tx));
      const added = unusable.find((path) => !stored.has(path));
      if (added !== undefined) return added;

      await tx
        .delete(t.agentDocuments)
        .where(and(eq(t.agentDocuments.agentId, agentId), eq(t.agentDocuments.repoId, repoId)));
      if (paths.length > 0) {
        await tx
          .insert(t.agentDocuments)
          .values(paths.map((path, order) => ({ agentId, repoId, path, order })));
      }
      return null;
    });
  }

  /** Number of agents per attached path, disabled agents included. */
  async agentCounts(repoId: string): Promise<Map<string, number>> {
    const rows = await this.db
      .select({ path: t.agentDocuments.path, agents: count() })
      .from(t.agentDocuments)
      .where(eq(t.agentDocuments.repoId, repoId))
      .groupBy(t.agentDocuments.path);
    return new Map(rows.map((row) => [row.path, row.agents]));
  }
}
