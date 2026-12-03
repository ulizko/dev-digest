import { and, desc, eq } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { VerifiedConvention } from './helpers.js';

export type ConventionRow = typeof t.conventions.$inferSelect;

export class ConventionsRepository {
  constructor(private db: Db) {}

  async list(repoId: string): Promise<ConventionRow[]> {
    return this.db
      .select()
      .from(t.conventions)
      .where(eq(t.conventions.repoId, repoId))
      .orderBy(desc(t.conventions.accepted), desc(t.conventions.confidence));
  }

  /**
   * Drop the repo's pending candidates and insert `rows`, skipping any whose
   * rule matches an accepted one. The repo row lock serializes concurrent scans.
   */
  async replacePending(repoId: string, workspaceId: string, rows: VerifiedConvention[]): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.select({ id: t.repos.id }).from(t.repos).where(eq(t.repos.id, repoId)).for('update');
      await tx
        .delete(t.conventions)
        .where(and(eq(t.conventions.repoId, repoId), eq(t.conventions.accepted, false)));
      const accepted = await tx
        .select({ rule: t.conventions.rule })
        .from(t.conventions)
        .where(eq(t.conventions.repoId, repoId));
      const taken = new Set(accepted.map((r) => r.rule.trim().toLowerCase()));
      const fresh = rows.filter((r) => !taken.has(r.rule.toLowerCase()));
      if (fresh.length === 0) return;
      await tx.insert(t.conventions).values(fresh.map((r) => ({ ...r, repoId, workspaceId, accepted: false })));
    });
  }
}
