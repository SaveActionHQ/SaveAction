/**
 * Organization Routes
 *
 * Handles organization CRUD, membership, and invite operations.
 */

import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Database } from '../db/index.js';
import { ApiTokenRepository } from '../repositories/ApiTokenRepository.js';
import { OrganizationRepository } from '../repositories/OrganizationRepository.js';
import { ProjectRepository } from '../repositories/ProjectRepository.js';
import { UserRepository } from '../repositories/UserRepository.js';
import { WebhookRepository } from '../repositories/WebhookRepository.js';
import {
  createTokenSchema,
  revokeTokenSchema,
  type CreateTokenRequest,
  type RevokeTokenRequest,
} from '../auth/api-token-types.js';
import { ApiTokenError, ApiTokenService } from '../services/ApiTokenService.js';
import { WebhookError, WebhookService } from '../services/WebhookService.js';
import {
  OrganizationError,
  OrganizationService,
  createOrganizationSchema,
  inviteOrganizationMemberSchema,
  updateOrganizationMemberRoleSchema,
  updateOrganizationSchema,
} from '../services/OrganizationService.js';
import type { EmailService } from '../services/EmailService.js';

interface OrganizationRoutesOptions {
  db: Database;
  emailService?: EmailService;
  appBaseUrl?: string;
  inviteExpiryHours?: number;
}

function handleOrganizationError(error: unknown, reply: FastifyReply): FastifyReply {
  if (error instanceof ApiTokenError) {
    return reply.status(error.statusCode).send({
      success: false,
      error: {
        code: error.code,
        message: error.message,
      },
    });
  }

  if (error instanceof WebhookError) {
    return reply.status(error.statusCode).send({
      success: false,
      error: {
        code: error.code,
        message: error.message,
      },
    });
  }

  if (error instanceof OrganizationError) {
    return reply.status(error.statusCode).send({
      success: false,
      error: {
        code: error.code,
        message: error.message,
      },
    });
  }

  if (error instanceof z.ZodError) {
    return reply.status(400).send({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid request data',
        details: error.errors,
      },
    });
  }

  console.error('Unexpected organization error:', error);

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

const organizationRoutes: FastifyPluginAsync<OrganizationRoutesOptions> = async (
  fastify,
  options
) => {
  const organizationRepository = new OrganizationRepository(options.db);
  const userRepository = new UserRepository(options.db);
  const tokenRepository = new ApiTokenRepository(options.db);
  const projectRepository = new ProjectRepository(options.db);
  const webhookRepository = new WebhookRepository(options.db);
  const organizationService = new OrganizationService(
    organizationRepository,
    userRepository,
    options.emailService,
    {
      appBaseUrl: options.appBaseUrl,
      inviteExpiryHours: options.inviteExpiryHours,
    }
  );
  const tokenService = new ApiTokenService(tokenRepository, {
    maxTokensPerUser: 10,
    organizationRepository,
    projectRepository,
  });
  const webhookService = new WebhookService(webhookRepository);

  const requireJwtSession = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    await fastify.authenticate(request, reply);

    if (reply.sent) {
      return;
    }

    if (request.apiToken) {
      await reply.status(403).send({
        success: false,
        error: {
          code: 'JWT_REQUIRED',
          message: 'Organization management requires JWT authentication (login session)',
        },
      });
    }
  };

  const requireOrganizationAdmin = async (userId: string, orgId: string): Promise<void> => {
    const organization = await organizationService.getOrganization(userId, orgId);

    if (organization.role !== 'owner' && organization.role !== 'admin') {
      throw new OrganizationError(
        'Organization admin or owner access is required',
        'ORG_ADMIN_REQUIRED',
        403
      );
    }
  };

  const listWebhookQuerySchema = z.object({
    page: z.coerce.number().int().positive().optional(),
    limit: z.coerce.number().int().positive().max(100).optional(),
    status: z.enum(['active', 'paused', 'disabled', 'suspended']).optional(),
  });

  const listDeliveryQuerySchema = z.object({
    page: z.coerce.number().int().positive().optional(),
    limit: z.coerce.number().int().positive().max(100).optional(),
  });

  fastify.get<{
    Params: { token: string };
  }>(
    '/invites/:token',
    {
      schema: {
        params: {
          type: 'object',
          required: ['token'],
          properties: {
            token: { type: 'string', minLength: 1 },
          },
        },
      },
    },
    async (request, reply) => {
      try {
        const result = await organizationService.getInvitePreview(request.params.token);
        return reply.send({ success: true, data: result });
      } catch (error) {
        return handleOrganizationError(error, reply);
      }
    }
  );

  fastify.post<{
    Params: { orgId: string };
    Body: CreateTokenRequest;
  }>(
    '/:orgId/tokens',
    {
      preHandler: requireJwtSession,
      schema: {
        params: {
          type: 'object',
          required: ['orgId'],
          properties: {
            orgId: { type: 'string', format: 'uuid' },
          },
        },
        body: {
          type: 'object',
          required: ['name'],
          properties: {
            name: { type: 'string', minLength: 1, maxLength: 255 },
            scopes: {
              type: 'array',
              items: { type: 'string' },
              minItems: 1,
            },
            projectIds: {
              type: 'array',
              items: { type: 'string' },
              minItems: 1,
            },
            expiresAt: { type: 'string', format: 'date-time', nullable: true },
          },
        },
      },
    },
    async (request, reply) => {
      try {
        const validatedData = createTokenSchema.parse(request.body);
        const result = await tokenService.createOrganizationToken(
          getUserId(request),
          request.params.orgId,
          validatedData
        );

        return reply.status(201).send({ success: true, data: result });
      } catch (error) {
        return handleOrganizationError(error, reply);
      }
    }
  );

  fastify.get<{
    Params: { orgId: string };
    Querystring: { active?: boolean };
  }>(
    '/:orgId/tokens',
    {
      preHandler: requireJwtSession,
      schema: {
        params: {
          type: 'object',
          required: ['orgId'],
          properties: {
            orgId: { type: 'string', format: 'uuid' },
          },
        },
        querystring: {
          type: 'object',
          properties: {
            active: { type: 'boolean' },
          },
        },
      },
    },
    async (request, reply) => {
      try {
        const { active } = request.query as { active?: boolean };
        const result = active
          ? await tokenService.listActiveOrganizationTokens(
              getUserId(request),
              request.params.orgId
            )
          : await tokenService.listOrganizationTokens(getUserId(request), request.params.orgId);

        return reply.send({ success: true, data: result });
      } catch (error) {
        return handleOrganizationError(error, reply);
      }
    }
  );

  fastify.post<{
    Params: { orgId: string; tokenId: string };
    Body: RevokeTokenRequest;
  }>(
    '/:orgId/tokens/:tokenId/revoke',
    {
      preHandler: requireJwtSession,
      schema: {
        params: {
          type: 'object',
          required: ['orgId', 'tokenId'],
          properties: {
            orgId: { type: 'string', format: 'uuid' },
            tokenId: { type: 'string', format: 'uuid' },
          },
        },
        body: {
          type: 'object',
          properties: {
            reason: { type: 'string', maxLength: 255 },
          },
        },
      },
    },
    async (request, reply) => {
      try {
        const validatedData = revokeTokenSchema.parse(request.body || {});
        const token = await tokenService.revokeOrganizationToken(
          request.params.tokenId,
          getUserId(request),
          request.params.orgId,
          validatedData.reason
        );

        return reply.send({
          success: true,
          data: {
            id: token.id,
            name: token.name,
            revokedAt: token.revokedAt,
          },
        });
      } catch (error) {
        return handleOrganizationError(error, reply);
      }
    }
  );

  fastify.delete<{
    Params: { orgId: string; tokenId: string };
  }>(
    '/:orgId/tokens/:tokenId',
    {
      preHandler: requireJwtSession,
      schema: {
        params: {
          type: 'object',
          required: ['orgId', 'tokenId'],
          properties: {
            orgId: { type: 'string', format: 'uuid' },
            tokenId: { type: 'string', format: 'uuid' },
          },
        },
      },
    },
    async (request, reply) => {
      try {
        await tokenService.deleteOrganizationToken(
          request.params.tokenId,
          getUserId(request),
          request.params.orgId
        );

        return reply.send({
          success: true,
          data: {
            message: 'Token deleted successfully',
          },
        });
      } catch (error) {
        return handleOrganizationError(error, reply);
      }
    }
  );

  fastify.get<{
    Params: { orgId: string };
  }>(
    '/:orgId/webhooks',
    {
      preHandler: requireJwtSession,
    },
    async (request, reply) => {
      try {
        const userId = getUserId(request);
        await requireOrganizationAdmin(userId, request.params.orgId);
        const query = listWebhookQuerySchema.parse(request.query);

        const result = await webhookService.listForOrganization(
          request.params.orgId,
          { status: query.status },
          { page: query.page, limit: query.limit }
        );

        return reply.send({ success: true, ...result });
      } catch (error) {
        return handleOrganizationError(error, reply);
      }
    }
  );

  fastify.post<{
    Params: { orgId: string };
  }>(
    '/:orgId/webhooks',
    {
      preHandler: requireJwtSession,
    },
    async (request, reply) => {
      try {
        const userId = getUserId(request);
        await requireOrganizationAdmin(userId, request.params.orgId);
        const webhook = await webhookService.createForOrganization(
          userId,
          request.params.orgId,
          request.body
        );

        return reply.status(201).send({ success: true, data: webhook });
      } catch (error) {
        return handleOrganizationError(error, reply);
      }
    }
  );

  fastify.get<{
    Params: { orgId: string; webhookId: string };
  }>(
    '/:orgId/webhooks/:webhookId',
    {
      preHandler: requireJwtSession,
    },
    async (request, reply) => {
      try {
        const userId = getUserId(request);
        await requireOrganizationAdmin(userId, request.params.orgId);
        const webhook = await webhookService.getByIdForOrganization(
          request.params.orgId,
          request.params.webhookId
        );

        return reply.send({ success: true, data: webhook });
      } catch (error) {
        return handleOrganizationError(error, reply);
      }
    }
  );

  fastify.patch<{
    Params: { orgId: string; webhookId: string };
  }>(
    '/:orgId/webhooks/:webhookId',
    {
      preHandler: requireJwtSession,
    },
    async (request, reply) => {
      try {
        const userId = getUserId(request);
        await requireOrganizationAdmin(userId, request.params.orgId);
        const webhook = await webhookService.updateForOrganization(
          request.params.orgId,
          request.params.webhookId,
          request.body
        );

        return reply.send({ success: true, data: webhook });
      } catch (error) {
        return handleOrganizationError(error, reply);
      }
    }
  );

  fastify.delete<{
    Params: { orgId: string; webhookId: string };
  }>(
    '/:orgId/webhooks/:webhookId',
    {
      preHandler: requireJwtSession,
    },
    async (request, reply) => {
      try {
        const userId = getUserId(request);
        await requireOrganizationAdmin(userId, request.params.orgId);
        await webhookService.deleteForOrganization(request.params.orgId, request.params.webhookId);

        return reply.send({ success: true });
      } catch (error) {
        return handleOrganizationError(error, reply);
      }
    }
  );

  fastify.post<{
    Params: { orgId: string; webhookId: string };
  }>(
    '/:orgId/webhooks/:webhookId/test',
    {
      preHandler: requireJwtSession,
    },
    async (request, reply) => {
      try {
        const userId = getUserId(request);
        await requireOrganizationAdmin(userId, request.params.orgId);
        const delivery = await webhookService.testDeliveryForOrganization(
          request.params.orgId,
          request.params.webhookId
        );

        return reply.send({ success: true, data: delivery });
      } catch (error) {
        return handleOrganizationError(error, reply);
      }
    }
  );

  fastify.get<{
    Params: { orgId: string; webhookId: string };
  }>(
    '/:orgId/webhooks/:webhookId/deliveries',
    {
      preHandler: requireJwtSession,
    },
    async (request, reply) => {
      try {
        const userId = getUserId(request);
        await requireOrganizationAdmin(userId, request.params.orgId);
        const query = listDeliveryQuerySchema.parse(request.query);

        const result = await webhookService.listDeliveriesForOrganization(
          request.params.orgId,
          request.params.webhookId,
          { page: query.page, limit: query.limit }
        );

        return reply.send({ success: true, ...result });
      } catch (error) {
        return handleOrganizationError(error, reply);
      }
    }
  );

  fastify.get<{
    Params: { orgId: string; webhookId: string; deliveryId: string };
  }>(
    '/:orgId/webhooks/:webhookId/deliveries/:deliveryId',
    {
      preHandler: requireJwtSession,
    },
    async (request, reply) => {
      try {
        const userId = getUserId(request);
        await requireOrganizationAdmin(userId, request.params.orgId);
        const delivery = await webhookService.getDeliveryForOrganization(
          request.params.orgId,
          request.params.webhookId,
          request.params.deliveryId
        );

        return reply.send({ success: true, data: delivery });
      } catch (error) {
        return handleOrganizationError(error, reply);
      }
    }
  );

  fastify.post<{
    Params: { orgId: string; webhookId: string; deliveryId: string };
  }>(
    '/:orgId/webhooks/:webhookId/deliveries/:deliveryId/redeliver',
    {
      preHandler: requireJwtSession,
    },
    async (request, reply) => {
      try {
        const userId = getUserId(request);
        await requireOrganizationAdmin(userId, request.params.orgId);
        const delivery = await webhookService.redeliverForOrganization(
          request.params.orgId,
          request.params.webhookId,
          request.params.deliveryId
        );

        return reply.send({ success: true, data: delivery });
      } catch (error) {
        return handleOrganizationError(error, reply);
      }
    }
  );

  fastify.post<{
    Body: z.infer<typeof createOrganizationSchema>;
  }>(
    '/',
    {
      preHandler: requireJwtSession,
      schema: {
        body: {
          type: 'object',
          required: ['name'],
          properties: {
            name: { type: 'string', minLength: 1, maxLength: 255 },
            slug: { type: 'string', minLength: 1, maxLength: 255 },
          },
        },
      },
    },
    async (request, reply) => {
      try {
        const result = await organizationService.createOrganization(
          getUserId(request),
          request.body
        );
        return reply.status(201).send({ success: true, data: result });
      } catch (error) {
        return handleOrganizationError(error, reply);
      }
    }
  );

  fastify.get(
    '/',
    {
      preHandler: requireJwtSession,
    },
    async (request, reply) => {
      try {
        const result = await organizationService.listOrganizations(getUserId(request));
        return reply.send({ success: true, data: result });
      } catch (error) {
        return handleOrganizationError(error, reply);
      }
    }
  );

  fastify.get<{
    Params: { slug: string };
    Querystring: { excludeOrgId?: string };
  }>(
    '/check-slug/:slug',
    {
      preHandler: requireJwtSession,
      schema: {
        params: {
          type: 'object',
          required: ['slug'],
          properties: {
            slug: { type: 'string', minLength: 1, maxLength: 255 },
          },
        },
        querystring: {
          type: 'object',
          properties: {
            excludeOrgId: { type: 'string', format: 'uuid' },
          },
        },
        response: {
          200: {
            type: 'object',
            properties: {
              success: { type: 'boolean' },
              data: {
                type: 'object',
                properties: {
                  available: { type: 'boolean' },
                  slug: { type: 'string' },
                },
              },
            },
          },
        },
      },
    },
    async (request, reply) => {
      try {
        const query = request.query as { excludeOrgId?: string };
        const available = await organizationService.checkSlugAvailability(
          getUserId(request),
          request.params.slug,
          query.excludeOrgId
        );

        return reply.send({
          success: true,
          data: { available, slug: request.params.slug },
        });
      } catch (error) {
        return handleOrganizationError(error, reply);
      }
    }
  );

  fastify.get<{
    Params: { slug: string };
  }>(
    '/by-slug/:slug',
    {
      preHandler: requireJwtSession,
      schema: {
        params: {
          type: 'object',
          required: ['slug'],
          properties: {
            slug: { type: 'string', minLength: 1, maxLength: 255 },
          },
        },
      },
    },
    async (request, reply) => {
      try {
        const result = await organizationService.getOrganizationBySlug(
          getUserId(request),
          request.params.slug
        );
        return reply.send({ success: true, data: result });
      } catch (error) {
        return handleOrganizationError(error, reply);
      }
    }
  );

  fastify.post<{
    Params: { token: string };
  }>(
    '/invites/:token/accept',
    {
      preHandler: requireJwtSession,
      schema: {
        params: {
          type: 'object',
          required: ['token'],
          properties: {
            token: { type: 'string', minLength: 1 },
          },
        },
      },
    },
    async (request, reply) => {
      try {
        const result = await organizationService.acceptInvite(
          getUserId(request),
          request.params.token
        );
        return reply.send({ success: true, data: result });
      } catch (error) {
        return handleOrganizationError(error, reply);
      }
    }
  );

  fastify.post<{
    Params: { token: string };
  }>(
    '/invites/:token/decline',
    {
      preHandler: requireJwtSession,
      schema: {
        params: {
          type: 'object',
          required: ['token'],
          properties: {
            token: { type: 'string', minLength: 1 },
          },
        },
      },
    },
    async (request, reply) => {
      try {
        const result = await organizationService.declineInvite(
          getUserId(request),
          request.params.token
        );
        return reply.send({ success: true, data: result });
      } catch (error) {
        return handleOrganizationError(error, reply);
      }
    }
  );

  fastify.get<{
    Params: { orgId: string };
  }>(
    '/:orgId',
    {
      preHandler: requireJwtSession,
      schema: {
        params: {
          type: 'object',
          required: ['orgId'],
          properties: {
            orgId: { type: 'string', format: 'uuid' },
          },
        },
      },
    },
    async (request, reply) => {
      try {
        const result = await organizationService.getOrganization(
          getUserId(request),
          request.params.orgId
        );
        return reply.send({ success: true, data: result });
      } catch (error) {
        return handleOrganizationError(error, reply);
      }
    }
  );

  fastify.put<{
    Params: { orgId: string };
    Body: z.infer<typeof updateOrganizationSchema>;
  }>(
    '/:orgId',
    {
      preHandler: requireJwtSession,
      schema: {
        params: {
          type: 'object',
          required: ['orgId'],
          properties: {
            orgId: { type: 'string', format: 'uuid' },
          },
        },
        body: {
          type: 'object',
          properties: {
            name: { type: 'string', minLength: 1, maxLength: 255 },
            slug: { type: 'string', minLength: 1, maxLength: 255 },
          },
        },
      },
    },
    async (request, reply) => {
      try {
        const result = await organizationService.updateOrganization(
          getUserId(request),
          request.params.orgId,
          request.body
        );
        return reply.send({ success: true, data: result });
      } catch (error) {
        return handleOrganizationError(error, reply);
      }
    }
  );

  fastify.delete<{
    Params: { orgId: string };
  }>(
    '/:orgId',
    {
      preHandler: requireJwtSession,
      schema: {
        params: {
          type: 'object',
          required: ['orgId'],
          properties: {
            orgId: { type: 'string', format: 'uuid' },
          },
        },
      },
    },
    async (request, reply) => {
      try {
        await organizationService.deleteOrganization(getUserId(request), request.params.orgId);
        return reply.status(204).send();
      } catch (error) {
        return handleOrganizationError(error, reply);
      }
    }
  );

  fastify.get<{
    Params: { orgId: string };
  }>(
    '/:orgId/members',
    {
      preHandler: requireJwtSession,
      schema: {
        params: {
          type: 'object',
          required: ['orgId'],
          properties: {
            orgId: { type: 'string', format: 'uuid' },
          },
        },
      },
    },
    async (request, reply) => {
      try {
        const result = await organizationService.listMembers(
          getUserId(request),
          request.params.orgId
        );
        return reply.send({ success: true, data: result });
      } catch (error) {
        return handleOrganizationError(error, reply);
      }
    }
  );

  fastify.patch<{
    Params: { orgId: string; memberUserId: string };
    Body: z.infer<typeof updateOrganizationMemberRoleSchema>;
  }>(
    '/:orgId/members/:memberUserId',
    {
      preHandler: requireJwtSession,
      schema: {
        params: {
          type: 'object',
          required: ['orgId', 'memberUserId'],
          properties: {
            orgId: { type: 'string', format: 'uuid' },
            memberUserId: { type: 'string', format: 'uuid' },
          },
        },
        body: {
          type: 'object',
          required: ['role'],
          properties: {
            role: { type: 'string', enum: ['admin', 'member', 'viewer'] },
          },
        },
      },
    },
    async (request, reply) => {
      try {
        const result = await organizationService.updateMemberRole(
          getUserId(request),
          request.params.orgId,
          request.params.memberUserId,
          request.body
        );
        return reply.send({ success: true, data: result });
      } catch (error) {
        return handleOrganizationError(error, reply);
      }
    }
  );

  fastify.delete<{
    Params: { orgId: string; memberUserId: string };
  }>(
    '/:orgId/members/:memberUserId',
    {
      preHandler: requireJwtSession,
      schema: {
        params: {
          type: 'object',
          required: ['orgId', 'memberUserId'],
          properties: {
            orgId: { type: 'string', format: 'uuid' },
            memberUserId: { type: 'string', format: 'uuid' },
          },
        },
      },
    },
    async (request, reply) => {
      try {
        await organizationService.removeMember(
          getUserId(request),
          request.params.orgId,
          request.params.memberUserId
        );
        return reply.status(204).send();
      } catch (error) {
        return handleOrganizationError(error, reply);
      }
    }
  );

  fastify.get<{
    Params: { orgId: string };
  }>(
    '/:orgId/invites',
    {
      preHandler: requireJwtSession,
      schema: {
        params: {
          type: 'object',
          required: ['orgId'],
          properties: {
            orgId: { type: 'string', format: 'uuid' },
          },
        },
      },
    },
    async (request, reply) => {
      try {
        const result = await organizationService.listInvites(
          getUserId(request),
          request.params.orgId
        );
        return reply.send({ success: true, data: result });
      } catch (error) {
        return handleOrganizationError(error, reply);
      }
    }
  );

  fastify.post<{
    Params: { orgId: string };
    Body: z.infer<typeof inviteOrganizationMemberSchema>;
  }>(
    '/:orgId/invites',
    {
      preHandler: requireJwtSession,
      schema: {
        params: {
          type: 'object',
          required: ['orgId'],
          properties: {
            orgId: { type: 'string', format: 'uuid' },
          },
        },
        body: {
          type: 'object',
          required: ['email'],
          properties: {
            email: { type: 'string', format: 'email', maxLength: 255 },
            role: { type: 'string', enum: ['admin', 'member', 'viewer'] },
          },
        },
      },
    },
    async (request, reply) => {
      try {
        const result = await organizationService.inviteMember(
          getUserId(request),
          request.params.orgId,
          request.body
        );
        return reply.status(201).send({ success: true, data: result });
      } catch (error) {
        return handleOrganizationError(error, reply);
      }
    }
  );

  fastify.delete<{
    Params: { orgId: string; inviteId: string };
  }>(
    '/:orgId/invites/:inviteId',
    {
      preHandler: requireJwtSession,
      schema: {
        params: {
          type: 'object',
          required: ['orgId', 'inviteId'],
          properties: {
            orgId: { type: 'string', format: 'uuid' },
            inviteId: { type: 'string', format: 'uuid' },
          },
        },
      },
    },
    async (request, reply) => {
      try {
        const result = await organizationService.revokeInvite(
          getUserId(request),
          request.params.orgId,
          request.params.inviteId
        );
        return reply.send({ success: true, data: result });
      } catch (error) {
        return handleOrganizationError(error, reply);
      }
    }
  );
};

export default organizationRoutes;
