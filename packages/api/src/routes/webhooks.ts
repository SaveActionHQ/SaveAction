/**
 * Webhook Routes
 *
 * Handles webhook CRUD, delivery management, and manual redeliver.
 * All routes require JWT authentication.
 *
 * Endpoints:
 * - GET    /webhooks                                           - List webhooks
 * - POST   /webhooks                                          - Create webhook
 * - GET    /webhooks/:id                                      - Get webhook
 * - PATCH  /webhooks/:id                                      - Update webhook
 * - DELETE /webhooks/:id                                      - Delete webhook
 * - POST   /webhooks/:id/test                                 - Send test delivery
 * - GET    /webhooks/:id/deliveries                           - List deliveries
 * - GET    /webhooks/:id/deliveries/:deliveryId               - Get delivery
 * - POST   /webhooks/:id/deliveries/:deliveryId/redeliver     - Redeliver
 */

import type { FastifyPluginAsync, FastifyReply } from 'fastify';
import { z } from 'zod';
import {
  WebhookService,
  WebhookError,
  createWebhookSchema,
  updateWebhookSchema,
} from '../services/WebhookService.js';
import { WebhookRepository } from '../repositories/WebhookRepository.js';
import type { Database } from '../db/index.js';

// ─── Plugin options ───────────────────────────────────────────────────────────

interface WebhookRoutesOptions {
  db: Database;
}

// ─── Query schemas ────────────────────────────────────────────────────────────

const listWebhooksQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
  status: z.enum(['active', 'paused', 'disabled', 'suspended']).optional(),
});

const listDeliveriesQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

// ─── Error handler ────────────────────────────────────────────────────────────

function handleWebhookError(error: unknown, reply: FastifyReply): FastifyReply {
  if (error instanceof WebhookError) {
    return reply.status(error.statusCode).send({
      success: false,
      error: { code: error.code, message: error.message },
    });
  }

  if (error instanceof z.ZodError) {
    return reply.status(400).send({
      success: false,
      error: { code: 'VALIDATION_ERROR', message: 'Invalid request data', details: error.errors },
    });
  }

  console.error('Unexpected Webhook error:', error);

  return reply.status(500).send({
    success: false,
    error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' },
  });
}

// ─── Route plugin ─────────────────────────────────────────────────────────────

const webhookRoutes: FastifyPluginAsync<WebhookRoutesOptions> = async (fastify, options) => {
  const { db } = options;

  const webhookRepository = new WebhookRepository(db);
  const webhookService = new WebhookService(webhookRepository);

  // All routes require JWT authentication
  fastify.addHook('onRequest', async (request, reply) => {
    await fastify.authenticate(request, reply);
  });

  // ── GET /webhooks ─────────────────────────────────────────────────────────

  fastify.get('/', async (request, reply) => {
    try {
      const userId = (request.user as { sub: string }).sub;
      const query = listWebhooksQuerySchema.parse(request.query);

      const result = await webhookService.list(
        userId,
        { status: query.status },
        { page: query.page, limit: query.limit }
      );

      return reply.status(200).send({ success: true, ...result });
    } catch (error) {
      return handleWebhookError(error, reply);
    }
  });

  // ── POST /webhooks ────────────────────────────────────────────────────────

  fastify.post('/', async (request, reply) => {
    try {
      const userId = (request.user as { sub: string }).sub;
      const validated = createWebhookSchema.parse(request.body);
      const webhook = await webhookService.create(userId, validated);

      return reply.status(201).send({ success: true, data: webhook });
    } catch (error) {
      return handleWebhookError(error, reply);
    }
  });

  // ── GET /webhooks/:id ─────────────────────────────────────────────────────

  fastify.get<{ Params: { id: string } }>('/:id', async (request, reply) => {
    try {
      const userId = (request.user as { sub: string }).sub;
      const webhook = await webhookService.getById(userId, request.params.id);

      return reply.status(200).send({ success: true, data: webhook });
    } catch (error) {
      return handleWebhookError(error, reply);
    }
  });

  // ── PATCH /webhooks/:id ───────────────────────────────────────────────────

  fastify.patch<{ Params: { id: string } }>('/:id', async (request, reply) => {
    try {
      const userId = (request.user as { sub: string }).sub;
      const validated = updateWebhookSchema.parse(request.body);
      const webhook = await webhookService.update(userId, request.params.id, validated);

      return reply.status(200).send({ success: true, data: webhook });
    } catch (error) {
      return handleWebhookError(error, reply);
    }
  });

  // ── DELETE /webhooks/:id ──────────────────────────────────────────────────

  fastify.delete<{ Params: { id: string } }>('/:id', async (request, reply) => {
    try {
      const userId = (request.user as { sub: string }).sub;
      await webhookService.delete(userId, request.params.id);

      return reply.status(200).send({ success: true });
    } catch (error) {
      return handleWebhookError(error, reply);
    }
  });

  // ── POST /webhooks/:id/test ───────────────────────────────────────────────

  fastify.post<{ Params: { id: string } }>('/:id/test', async (request, reply) => {
    try {
      const userId = (request.user as { sub: string }).sub;
      const delivery = await webhookService.testDelivery(userId, request.params.id);

      return reply.status(200).send({ success: true, data: delivery });
    } catch (error) {
      return handleWebhookError(error, reply);
    }
  });

  // ── GET /webhooks/:id/deliveries ──────────────────────────────────────────

  fastify.get<{ Params: { id: string } }>('/:id/deliveries', async (request, reply) => {
    try {
      const userId = (request.user as { sub: string }).sub;
      const query = listDeliveriesQuerySchema.parse(request.query);

      const result = await webhookService.listDeliveries(userId, request.params.id, {
        page: query.page,
        limit: query.limit,
      });

      return reply.status(200).send({ success: true, ...result });
    } catch (error) {
      return handleWebhookError(error, reply);
    }
  });

  // ── GET /webhooks/:id/deliveries/:deliveryId ──────────────────────────────

  fastify.get<{ Params: { id: string; deliveryId: string } }>(
    '/:id/deliveries/:deliveryId',
    async (request, reply) => {
      try {
        const userId = (request.user as { sub: string }).sub;
        const delivery = await webhookService.getDelivery(
          userId,
          request.params.id,
          request.params.deliveryId
        );

        return reply.status(200).send({ success: true, data: delivery });
      } catch (error) {
        return handleWebhookError(error, reply);
      }
    }
  );

  // ── POST /webhooks/:id/deliveries/:deliveryId/redeliver ───────────────────

  fastify.post<{ Params: { id: string; deliveryId: string } }>(
    '/:id/deliveries/:deliveryId/redeliver',
    async (request, reply) => {
      try {
        const userId = (request.user as { sub: string }).sub;
        const delivery = await webhookService.redeliver(
          userId,
          request.params.id,
          request.params.deliveryId
        );

        return reply.status(200).send({ success: true, data: delivery });
      } catch (error) {
        return handleWebhookError(error, reply);
      }
    }
  );
};

export default webhookRoutes;
