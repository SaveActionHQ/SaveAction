import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import type { Database } from '../db/index.js';
import { requireScopes } from '../plugins/jwt.js';
import { OrganizationRepository } from '../repositories/OrganizationRepository.js';
import { UserRepository } from '../repositories/UserRepository.js';
import { OrganizationError, OrganizationService } from '../services/OrganizationService.js';

interface WorkspaceRoutesOptions {
  db: Database;
}

function handleWorkspaceError(error: unknown, reply: FastifyReply): FastifyReply {
  if (error instanceof OrganizationError) {
    return reply.status(error.statusCode).send({
      success: false,
      error: {
        code: error.code,
        message: error.message,
      },
    });
  }

  console.error('Unexpected workspace error:', error);

  return reply.status(500).send({
    success: false,
    error: {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred',
    },
  });
}

function getUserId(request: FastifyRequest): string {
  return (request.user as { sub: string }).sub;
}

const workspaceRoutes: FastifyPluginAsync<WorkspaceRoutesOptions> = async (fastify, options) => {
  const organizationRepository = new OrganizationRepository(options.db);
  const userRepository = new UserRepository(options.db);
  const organizationService = new OrganizationService(organizationRepository, userRepository);

  fastify.addHook('onRequest', async (request, reply) => {
    await fastify.authenticate(request, reply);

    if (reply.sent) {
      return;
    }

    if (request.apiToken && !requireScopes(request, reply, ['projects:read'])) {
      return;
    }
  });

  fastify.get(
    '/',
    {
      schema: {
        response: {
          200: {
            type: 'object',
            properties: {
              success: { type: 'boolean' },
              data: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    id: { type: 'string' },
                    orgId: { type: 'string', nullable: true },
                    type: { type: 'string', enum: ['personal', 'organization'] },
                    name: { type: 'string' },
                    slug: { type: 'string' },
                    role: { type: 'string', enum: ['owner', 'admin', 'member', 'viewer'] },
                    ownerId: { type: 'string', nullable: true },
                    plan: { type: 'string', nullable: true },
                    createdAt: { type: 'string', format: 'date-time', nullable: true },
                    updatedAt: { type: 'string', format: 'date-time', nullable: true },
                  },
                },
              },
            },
          },
        },
      },
    },
    async (request, reply) => {
      try {
        const workspaces = await organizationService.listWorkspaces(getUserId(request));
        const visibleWorkspaces = request.apiToken
          ? workspaces.filter((workspace) =>
              request.apiToken?.orgId
                ? workspace.orgId === request.apiToken.orgId
                : workspace.type === 'personal'
            )
          : workspaces;

        return reply.send({ success: true, data: visibleWorkspaces });
      } catch (error) {
        return handleWorkspaceError(error, reply);
      }
    }
  );
};

export default workspaceRoutes;
