/**
 * project-context HTTP module.
 *
 *   GET /repos/:id/context                 → ProjectDocumentList
 *   GET /repos/:id/context/document?path=  → ProjectDocumentText
 */
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ProjectDocumentList, ProjectDocumentText } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { ProjectContextService } from './service.js';

const DocumentQuery = z.object({ path: z.string().min(1) });

export default async function projectContextRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { container } = app;
  const service = new ProjectContextService(container);

  app.get(
    '/repos/:id/context',
    { schema: { params: IdParams, response: { 200: ProjectDocumentList } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.listDocuments(workspaceId, req.params.id);
    },
  );

  app.get(
    '/repos/:id/context/document',
    { schema: { params: IdParams, querystring: DocumentQuery, response: { 200: ProjectDocumentText } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.readDocument(workspaceId, req.params.id, req.query.path);
    },
  );
}
