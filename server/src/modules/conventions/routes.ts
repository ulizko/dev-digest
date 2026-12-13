import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ConventionUpdate } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { SkillBody, SkillDescription, SkillName } from '../skills/constants.js';
import { ConventionsService } from './service.js';

const ConventionParams = z.object({ id: z.string().uuid(), conventionId: z.string().uuid() });
const UpdateBody = ConventionUpdate.refine((b) => Object.keys(b).length > 0, {
  message: 'Provide at least one field to update',
});
const SkillBodyInput = z.object({ name: SkillName, description: SkillDescription, body: SkillBody });

export default async function conventionsRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = new ConventionsService(app.container);

  app.get('/repos/:id/conventions', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.list(workspaceId, req.params.id);
  });

  app.post('/repos/:id/conventions/extract', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.extract(workspaceId, req.params.id, req.log);
  });

  app.patch(
    '/repos/:id/conventions/:conventionId',
    { schema: { params: ConventionParams, body: UpdateBody } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.update(workspaceId, req.params.id, req.params.conventionId, req.body);
    },
  );

  app.delete('/repos/:id/conventions/:conventionId', { schema: { params: ConventionParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    await service.reject(workspaceId, req.params.id, req.params.conventionId);
    return { deleted: req.params.conventionId };
  });

  app.post('/repos/:id/conventions/skill', { schema: { params: IdParams, body: SkillBodyInput } }, async (req, reply) => {
    const { workspaceId } = await getContext(app.container, req);
    return reply.code(201).send(await service.createSkill(workspaceId, req.params.id, req.body));
  });
}
