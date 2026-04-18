import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Database } from '../db/index.js';
import { ExtensionAuthRepository } from '../repositories/ExtensionAuthRepository.js';
import { UserRepository } from '../repositories/UserRepository.js';
import { ExtensionAuthError, ExtensionAuthService } from '../services/ExtensionAuthService.js';

interface ExtensionAuthRoutesOptions {
  db: Database;
  appBaseUrl: string;
  accessTokenExpiry?: string;
  refreshTokenExpiry?: string;
  sessionExpiry?: string;
  approvedSessionExpiry?: string;
  pollIntervalMs?: number;
  refreshTokenSecret: string;
}

function handleExtensionAuthError(error: unknown, reply: FastifyReply): FastifyReply {
  if (error instanceof ExtensionAuthError) {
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

  console.error('Unexpected extension auth error:', error);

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

const extensionAuthRoutes: FastifyPluginAsync<ExtensionAuthRoutesOptions> = async (
  fastify,
  options
) => {
  const repository = new ExtensionAuthRepository(options.db);
  const userRepository = new UserRepository(options.db);
  const service = new ExtensionAuthService(fastify, repository, userRepository, {
    appBaseUrl: options.appBaseUrl,
    accessTokenExpiry: options.accessTokenExpiry,
    refreshTokenExpiry: options.refreshTokenExpiry,
    sessionExpiry: options.sessionExpiry,
    approvedSessionExpiry: options.approvedSessionExpiry,
    pollIntervalMs: options.pollIntervalMs,
    refreshTokenSecret: options.refreshTokenSecret,
  });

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
          message: 'Extension approval requires JWT authentication (login session)',
        },
      });
    }
  };

  fastify.post(
    '/sessions',
    {
      schema: {
        body: {
          type: 'object',
          required: ['source'],
          properties: {
            source: { type: 'string', enum: ['browser-extension'] },
          },
        },
      },
    },
    async (request, reply) => {
      try {
        const result = await service.createSession(request.body);
        return reply.status(201).send({ success: true, data: result });
      } catch (error) {
        return handleExtensionAuthError(error, reply);
      }
    }
  );

  fastify.get<{
    Params: { sessionId: string };
  }>('/sessions/:sessionId', async (request, reply) => {
    try {
      const result = await service.getSessionStatus(request.params.sessionId);
      return reply.send({ success: true, data: result });
    } catch (error) {
      return handleExtensionAuthError(error, reply);
    }
  });

  fastify.get<{
    Params: { sessionId: string };
  }>('/sessions/:sessionId/approval', async (request, reply) => {
    try {
      const result = await service.getSessionPreview(request.params.sessionId);
      return reply.send({ success: true, data: result });
    } catch (error) {
      return handleExtensionAuthError(error, reply);
    }
  });

  fastify.post<{
    Params: { sessionId: string };
  }>(
    '/sessions/:sessionId/approve',
    {
      preHandler: requireJwtSession,
    },
    async (request, reply) => {
      try {
        const result = await service.approveSession(request.params.sessionId, getUserId(request));
        return reply.send({ success: true, data: result });
      } catch (error) {
        return handleExtensionAuthError(error, reply);
      }
    }
  );

  fastify.post<{
    Params: { sessionId: string };
  }>(
    '/sessions/:sessionId/cancel',
    {
      preHandler: requireJwtSession,
    },
    async (request, reply) => {
      try {
        const result = await service.cancelSession(request.params.sessionId);
        return reply.send({ success: true, data: result });
      } catch (error) {
        return handleExtensionAuthError(error, reply);
      }
    }
  );

  fastify.post<{
    Body: { refreshToken: string };
  }>(
    '/sessions/refresh',
    {
      schema: {
        body: {
          type: 'object',
          required: ['refreshToken'],
          properties: {
            refreshToken: { type: 'string', minLength: 10 },
          },
        },
      },
    },
    async (request, reply) => {
      try {
        const result = await service.refreshTokens(request.body.refreshToken);
        return reply.send({ success: true, data: result });
      } catch (error) {
        return handleExtensionAuthError(error, reply);
      }
    }
  );

  fastify.post<{
    Body: { refreshToken?: string };
  }>(
    '/logout',
    {
      preHandler: requireJwtSession,
      schema: {
        body: {
          type: 'object',
          properties: {
            refreshToken: { type: 'string', minLength: 10 },
          },
        },
      },
    },
    async (request, reply) => {
      try {
        await service.logout(getUserId(request), request.body.refreshToken);
        return reply.send({ success: true, data: { loggedOut: true } });
      } catch (error) {
        return handleExtensionAuthError(error, reply);
      }
    }
  );
};

export default extensionAuthRoutes;
