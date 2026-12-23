/**
 * project-context HTTP module.
 *
 *   GET /repos/:id/context                 → ProjectDocumentList
 *   GET /repos/:id/context/document?path=  → ProjectDocumentText
 *   GET /agents/:id/documents?repo_id=     → AgentAttachments (own and inherited)
 *   PUT /agents/:id/documents              → AgentAttachments (replaces the own set)
 *   GET /skills/:id/documents?repo_id=     → DocumentAttachments
 *   PUT /skills/:id/documents              → DocumentAttachments (replaces the set)
 */
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { AgentAttachments, DocumentAttachments, ProjectDocumentList, ProjectDocumentText } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { MAX_ATTACHMENTS } from './constants.js';
import { ProjectContextService } from './service.js';

const DocumentQuery = z.object({ path: z.string().min(1) });
const AttachmentsQuery = z.object({ repo_id: z.string().uuid() });
const AttachmentsBody = z.object({
  repo_id: z.string().uuid(),
  paths: z
    .array(z.string().min(1).max(4096))
    .max(MAX_ATTACHMENTS)
    .refine((paths) => new Set(paths).size === paths.length, 'Paths must be unique'),
});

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

  app.get(
    '/agents/:id/documents',
    { schema: { params: IdParams, querystring: AttachmentsQuery, response: { 200: AgentAttachments } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.getAttachments(workspaceId, req.params.id, req.query.repo_id);
    },
  );

  app.put(
    '/agents/:id/documents',
    { schema: { params: IdParams, body: AttachmentsBody, response: { 200: AgentAttachments } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.saveAttachments(workspaceId, req.params.id, req.body.repo_id, req.body.paths);
    },
  );

  app.get(
    '/skills/:id/documents',
    { schema: { params: IdParams, querystring: AttachmentsQuery, response: { 200: DocumentAttachments } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.getSkillAttachments(workspaceId, req.params.id, req.query.repo_id);
    },
  );

  app.put(
    '/skills/:id/documents',
    { schema: { params: IdParams, body: AttachmentsBody, response: { 200: DocumentAttachments } } },
    async (req) => {
      const { workspaceId } = await getContext(container, req);
      return service.saveSkillAttachments(workspaceId, req.params.id, req.body.repo_id, req.body.paths);
    },
  );
}
