/**
 * Webhook Routes Tests
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import Fastify, { FastifyInstance } from 'fastify';
import type { SafeWebhook, SafeWebhookDelivery } from '../repositories/WebhookRepository.js';

// ─── Mock data ────────────────────────────────────────────────────────────────

const mockWebhook: SafeWebhook = {
  id: '550e8400-e29b-41d4-a716-446655440000',
  userId: 'user-123',
  orgId: null,
  name: 'My Webhook',
  url: 'https://example.com/webhook',
  secret: 'secret-abc',
  description: null,
  status: 'active',
  events: ['run.passed', 'run.failed'],
  customHeaders: null,
  maxRetries: 3,
  retryDelayMs: 1000,
  timeoutMs: 10000,
  consecutiveFailures: 0,
  suspendAfterFailures: 10,
  suspendedAt: null,
  suspendedReason: null,
  totalDeliveries: 5,
  successfulDeliveries: 4,
  failedDeliveries: 1,
  lastDeliveryAt: new Date('2026-04-04T10:00:00Z'),
  lastDeliveryStatus: 'success',
  lastResponseCode: '200',
  lastErrorMessage: null,
  deletedAt: null,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-04-04T10:00:00Z'),
};

const mockDelivery: SafeWebhookDelivery = {
  id: 'del-000',
  webhookId: mockWebhook.id,
  eventType: 'run.passed',
  eventId: 'run-456',
  payload: { run: { id: 'run-456', status: 'passed' } },
  success: true,
  attemptNumber: 1,
  requestUrl: 'https://example.com/webhook',
  requestHeaders: { 'Content-Type': 'application/json' },
  responseCode: '200',
  responseHeaders: { 'Content-Type': 'application/json' },
  responseBody: '{"ok":true}',
  responseTimeMs: 142,
  errorMessage: null,
  errorCode: null,
  deliveredAt: new Date('2026-04-04T10:00:00Z'),
  willRetryAt: null,
};

const mockPaginatedWebhooks = {
  data: [mockWebhook],
  pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false, hasPrevious: false },
};

const mockPaginatedDeliveries = {
  data: [mockDelivery],
  pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasNext: false, hasPrevious: false },
};

// ─── Service mock factory ─────────────────────────────────────────────────────

const createMockWebhookService = () => ({
  create: vi.fn().mockResolvedValue(mockWebhook),
  list: vi.fn().mockResolvedValue(mockPaginatedWebhooks),
  getById: vi.fn().mockResolvedValue(mockWebhook),
  update: vi.fn().mockResolvedValue(mockWebhook),
  delete: vi.fn().mockResolvedValue(undefined),
  testDelivery: vi.fn().mockResolvedValue(mockDelivery),
  listDeliveries: vi.fn().mockResolvedValue(mockPaginatedDeliveries),
  getDelivery: vi.fn().mockResolvedValue(mockDelivery),
  redeliver: vi.fn().mockResolvedValue(mockDelivery),
});

// Mock module — define error class inline to avoid hoisting issues
vi.mock('../services/WebhookService.js', () => {
  class WebhookError extends Error {
    constructor(
      message: string,
      public code: string,
      public statusCode: number = 400
    ) {
      super(message);
      this.name = 'WebhookError';
    }
  }

  return {
    WebhookService: vi.fn(),
    WebhookError,
    createWebhookSchema: { parse: (data: unknown) => data },
    updateWebhookSchema: { parse: (data: unknown) => data },
  };
});

// Import after mocking
import webhookRoutes from './webhooks.js';
import { WebhookService, WebhookError } from '../services/WebhookService.js';

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('Webhook Routes', () => {
  let app: FastifyInstance;
  let mockService: ReturnType<typeof createMockWebhookService>;

  beforeEach(async () => {
    vi.clearAllMocks();
    mockService = createMockWebhookService();

    (WebhookService as unknown as ReturnType<typeof vi.fn>).mockImplementation(() => mockService);

    app = Fastify();

    app.decorate('jwt', {} as any);
    app.decorateRequest('jwtVerify', async function () {
      (this as any).user = { sub: 'user-123', email: 'test@example.com' };
    });

    app.decorate('authenticate', async function (request: any, reply: any) {
      try {
        await request.jwtVerify();
        request.jwtPayload = request.user;
      } catch {
        return reply.status(401).send({
          success: false,
          error: { code: 'UNAUTHORIZED', message: 'Authentication required' },
        });
      }
    });

    await app.register(webhookRoutes, { prefix: '/api/webhooks', db: {} as any });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  // ── GET /webhooks ──────────────────────────────────────────────────────────

  describe('GET /api/webhooks', () => {
    it('should return list of webhooks', async () => {
      const response = await app.inject({ method: 'GET', url: '/api/webhooks' });

      expect(response.statusCode).toBe(200);
      const body = JSON.parse(response.payload);
      expect(body.success).toBe(true);
      expect(Array.isArray(body.data)).toBe(true);
      expect(body.data[0].id).toBe(mockWebhook.id);
      expect(mockService.list).toHaveBeenCalledWith(
        'user-123',
        { status: undefined },
        { page: undefined, limit: undefined }
      );
    });

    it('should pass status filter', async () => {
      await app.inject({ method: 'GET', url: '/api/webhooks?status=active' });

      expect(mockService.list).toHaveBeenCalledWith(
        'user-123',
        { status: 'active' },
        expect.anything()
      );
    });

    it('should pass pagination params', async () => {
      await app.inject({ method: 'GET', url: '/api/webhooks?page=2&limit=10' });

      expect(mockService.list).toHaveBeenCalledWith('user-123', expect.anything(), {
        page: 2,
        limit: 10,
      });
    });
  });

  // ── POST /webhooks ─────────────────────────────────────────────────────────

  describe('POST /api/webhooks', () => {
    it('should create a webhook and return 201', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/api/webhooks',
        payload: { name: 'My Webhook', url: 'https://example.com/webhook', events: ['run.passed'] },
      });

      expect(response.statusCode).toBe(201);
      const body = JSON.parse(response.payload);
      expect(body.success).toBe(true);
      expect(body.data.id).toBe(mockWebhook.id);
      expect(mockService.create).toHaveBeenCalled();
    });

    it('should return 429 when limit exceeded', async () => {
      mockService.create.mockRejectedValue(new WebhookError('Limit', 'LIMIT_EXCEEDED', 429));

      const response = await app.inject({
        method: 'POST',
        url: '/api/webhooks',
        payload: { name: 'W', url: 'https://example.com/webhook' },
      });

      expect(response.statusCode).toBe(429);
      const body = JSON.parse(response.payload);
      expect(body.error.code).toBe('LIMIT_EXCEEDED');
    });

    it('should return 400 for validation error', async () => {
      const { z } = await import('zod');
      mockService.create.mockRejectedValue(new z.ZodError([]));

      const response = await app.inject({
        method: 'POST',
        url: '/api/webhooks',
        payload: {},
      });

      expect(response.statusCode).toBe(400);
    });
  });

  // ── GET /webhooks/:id ──────────────────────────────────────────────────────

  describe('GET /api/webhooks/:id', () => {
    it('should return webhook by ID', async () => {
      const response = await app.inject({ method: 'GET', url: '/api/webhooks/wh-123' });

      expect(response.statusCode).toBe(200);
      const body = JSON.parse(response.payload);
      expect(body.data.id).toBe(mockWebhook.id);
    });

    it('should return 404 when not found', async () => {
      mockService.getById.mockRejectedValue(
        new WebhookError('Not found', 'WEBHOOK_NOT_FOUND', 404)
      );

      const response = await app.inject({ method: 'GET', url: '/api/webhooks/unknown' });
      expect(response.statusCode).toBe(404);
    });

    it('should return 403 for wrong user', async () => {
      mockService.getById.mockRejectedValue(new WebhookError('Forbidden', 'NOT_AUTHORIZED', 403));

      const response = await app.inject({ method: 'GET', url: '/api/webhooks/wh-other' });
      expect(response.statusCode).toBe(403);
    });
  });

  // ── PATCH /webhooks/:id ────────────────────────────────────────────────────

  describe('PATCH /api/webhooks/:id', () => {
    it('should update webhook and return 200', async () => {
      const response = await app.inject({
        method: 'PATCH',
        url: '/api/webhooks/wh-123',
        payload: { name: 'Renamed' },
      });

      expect(response.statusCode).toBe(200);
      const body = JSON.parse(response.payload);
      expect(body.success).toBe(true);
      expect(mockService.update).toHaveBeenCalled();
    });

    it('should return 404 when not found', async () => {
      mockService.update.mockRejectedValue(new WebhookError('Not found', 'WEBHOOK_NOT_FOUND', 404));

      const response = await app.inject({
        method: 'PATCH',
        url: '/api/webhooks/unknown',
        payload: { name: 'X' },
      });
      expect(response.statusCode).toBe(404);
    });
  });

  // ── DELETE /webhooks/:id ───────────────────────────────────────────────────

  describe('DELETE /api/webhooks/:id', () => {
    it('should delete webhook and return 200', async () => {
      const response = await app.inject({ method: 'DELETE', url: '/api/webhooks/wh-123' });

      expect(response.statusCode).toBe(200);
      expect(mockService.delete).toHaveBeenCalledWith('user-123', 'wh-123');
    });

    it('should return 404 when not found', async () => {
      mockService.delete.mockRejectedValue(new WebhookError('Not found', 'WEBHOOK_NOT_FOUND', 404));

      const response = await app.inject({ method: 'DELETE', url: '/api/webhooks/unknown' });
      expect(response.statusCode).toBe(404);
    });
  });

  // ── POST /webhooks/:id/test ────────────────────────────────────────────────

  describe('POST /api/webhooks/:id/test', () => {
    it('should send test delivery and return delivery record', async () => {
      const response = await app.inject({ method: 'POST', url: '/api/webhooks/wh-123/test' });

      expect(response.statusCode).toBe(200);
      const body = JSON.parse(response.payload);
      expect(body.success).toBe(true);
      expect(body.data.id).toBe(mockDelivery.id);
      expect(mockService.testDelivery).toHaveBeenCalledWith('user-123', 'wh-123');
    });
  });

  // ── GET /webhooks/:id/deliveries ───────────────────────────────────────────

  describe('GET /api/webhooks/:id/deliveries', () => {
    it('should return paginated delivery history', async () => {
      const response = await app.inject({ method: 'GET', url: '/api/webhooks/wh-123/deliveries' });

      expect(response.statusCode).toBe(200);
      const body = JSON.parse(response.payload);
      expect(body.success).toBe(true);
      expect(Array.isArray(body.data)).toBe(true);
    });

    it('should return 404 when webhook not found', async () => {
      mockService.listDeliveries.mockRejectedValue(
        new WebhookError('Not found', 'WEBHOOK_NOT_FOUND', 404)
      );

      const response = await app.inject({ method: 'GET', url: '/api/webhooks/unknown/deliveries' });
      expect(response.statusCode).toBe(404);
    });
  });

  // ── GET /webhooks/:id/deliveries/:deliveryId ───────────────────────────────

  describe('GET /api/webhooks/:id/deliveries/:deliveryId', () => {
    it('should return a single delivery', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/api/webhooks/wh-123/deliveries/del-000',
      });

      expect(response.statusCode).toBe(200);
      const body = JSON.parse(response.payload);
      expect(body.data.id).toBe(mockDelivery.id);
    });

    it('should return 404 when delivery not found', async () => {
      mockService.getDelivery.mockRejectedValue(
        new WebhookError('Not found', 'DELIVERY_NOT_FOUND', 404)
      );

      const response = await app.inject({
        method: 'GET',
        url: '/api/webhooks/wh-123/deliveries/unknown',
      });
      expect(response.statusCode).toBe(404);
    });
  });

  // ── POST /webhooks/:id/deliveries/:deliveryId/redeliver ───────────────────

  describe('POST /api/webhooks/:id/deliveries/:deliveryId/redeliver', () => {
    it('should redeliver and return new delivery record', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/api/webhooks/wh-123/deliveries/del-000/redeliver',
      });

      expect(response.statusCode).toBe(200);
      const body = JSON.parse(response.payload);
      expect(body.success).toBe(true);
      expect(mockService.redeliver).toHaveBeenCalledWith('user-123', 'wh-123', 'del-000');
    });

    it('should return 404 when delivery not found', async () => {
      mockService.redeliver.mockRejectedValue(
        new WebhookError('Not found', 'DELIVERY_NOT_FOUND', 404)
      );

      const response = await app.inject({
        method: 'POST',
        url: '/api/webhooks/wh-123/deliveries/unknown/redeliver',
      });
      expect(response.statusCode).toBe(404);
    });
  });
});
