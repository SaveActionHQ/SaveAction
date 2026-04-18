/**
 * Organization Routes Tests
 *
 * Focused on organization-scoped webhook management endpoints.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import type { SafeWebhook, SafeWebhookDelivery } from '../repositories/WebhookRepository.js';

const mockOrganization = {
  id: 'org-123',
  ownerId: 'user-123',
  name: 'Acme QA',
  slug: 'acme-qa',
  plan: 'free',
  role: 'admin',
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-01T00:00:00Z'),
};

const mockWebhook: SafeWebhook = {
  id: 'wh-123',
  userId: 'user-123',
  orgId: 'org-123',
  name: 'Org Webhook',
  url: 'https://example.com/webhook',
  secret: 'secret-abc',
  description: null,
  status: 'active',
  events: ['run.passed'],
  customHeaders: null,
  maxRetries: 3,
  retryDelayMs: 1000,
  timeoutMs: 10000,
  consecutiveFailures: 0,
  suspendAfterFailures: 10,
  suspendedAt: null,
  suspendedReason: null,
  totalDeliveries: 0,
  successfulDeliveries: 0,
  failedDeliveries: 0,
  lastDeliveryAt: null,
  lastDeliveryStatus: null,
  lastResponseCode: null,
  lastErrorMessage: null,
  deletedAt: null,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-01T00:00:00Z'),
};

const mockDelivery: SafeWebhookDelivery = {
  id: 'del-123',
  webhookId: 'wh-123',
  eventType: 'ping',
  eventId: null,
  payload: { ok: true },
  success: true,
  attemptNumber: 1,
  requestUrl: 'https://example.com/webhook',
  requestHeaders: { 'Content-Type': 'application/json' },
  responseCode: '200',
  responseHeaders: null,
  responseBody: 'ok',
  responseTimeMs: 120,
  errorMessage: null,
  errorCode: null,
  deliveredAt: new Date('2026-01-01T00:00:00Z'),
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

const createMockOrganizationService = () => ({
  getOrganization: vi.fn().mockResolvedValue(mockOrganization),
});

const createMockWebhookService = () => ({
  listForOrganization: vi.fn().mockResolvedValue(mockPaginatedWebhooks),
  createForOrganization: vi.fn().mockResolvedValue(mockWebhook),
  getByIdForOrganization: vi.fn().mockResolvedValue(mockWebhook),
  updateForOrganization: vi.fn().mockResolvedValue(mockWebhook),
  deleteForOrganization: vi.fn().mockResolvedValue(undefined),
  testDeliveryForOrganization: vi.fn().mockResolvedValue(mockDelivery),
  listDeliveriesForOrganization: vi.fn().mockResolvedValue(mockPaginatedDeliveries),
  getDeliveryForOrganization: vi.fn().mockResolvedValue(mockDelivery),
  redeliverForOrganization: vi.fn().mockResolvedValue(mockDelivery),
});

vi.mock('../services/ApiTokenService.js', () => {
  class ApiTokenError extends Error {
    constructor(
      message: string,
      public code: string,
      public statusCode: number = 400
    ) {
      super(message);
      this.name = 'ApiTokenError';
    }
  }

  return {
    ApiTokenService: vi.fn().mockImplementation(() => ({})),
    ApiTokenError,
  };
});

vi.mock('../services/OrganizationService.js', () => {
  class OrganizationError extends Error {
    constructor(
      message: string,
      public code: string,
      public statusCode: number = 400
    ) {
      super(message);
      this.name = 'OrganizationError';
    }
  }

  return {
    OrganizationService: vi.fn(),
    OrganizationError,
    createOrganizationSchema: { parse: (data: unknown) => data },
    inviteOrganizationMemberSchema: { parse: (data: unknown) => data },
    updateOrganizationMemberRoleSchema: { parse: (data: unknown) => data },
    updateOrganizationSchema: { parse: (data: unknown) => data },
  };
});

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
  };
});

import organizationRoutes from './organizations.js';
import { OrganizationService, OrganizationError } from '../services/OrganizationService.js';
import { WebhookService } from '../services/WebhookService.js';

describe('Organization Routes', () => {
  let app: FastifyInstance;
  let mockOrganizationService: ReturnType<typeof createMockOrganizationService>;
  let mockWebhookService: ReturnType<typeof createMockWebhookService>;

  beforeEach(async () => {
    vi.clearAllMocks();
    mockOrganizationService = createMockOrganizationService();
    mockWebhookService = createMockWebhookService();

    (OrganizationService as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      () => mockOrganizationService
    );
    (WebhookService as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      () => mockWebhookService
    );

    app = Fastify();

    app.decorate('jwt', {} as never);
    app.decorateRequest('jwtVerify', async function () {
      (this as { user?: { sub: string; email: string } }).user = {
        sub: 'user-123',
        email: 'test@example.com',
      };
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

    await app.register(organizationRoutes, { prefix: '/api/organizations', db: {} as never });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  describe('GET /api/organizations/:orgId/webhooks', () => {
    it('should return organization webhooks for admins', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/api/organizations/org-123/webhooks',
      });

      expect(response.statusCode).toBe(200);
      expect(mockWebhookService.listForOrganization).toHaveBeenCalledWith(
        'org-123',
        { status: undefined },
        { page: undefined, limit: undefined }
      );
    });

    it('should reject non-admin members', async () => {
      mockOrganizationService.getOrganization.mockResolvedValue({
        ...mockOrganization,
        role: 'member',
      });

      const response = await app.inject({
        method: 'GET',
        url: '/api/organizations/org-123/webhooks',
      });

      expect(response.statusCode).toBe(403);
      const body = JSON.parse(response.payload);
      expect(body.error.code).toBe('ORG_ADMIN_REQUIRED');
    });
  });

  describe('POST /api/organizations/:orgId/webhooks', () => {
    it('should create an organization webhook', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/api/organizations/org-123/webhooks',
        payload: {
          name: 'Org Webhook',
          url: 'https://example.com/webhook',
          events: ['run.passed'],
        },
      });

      expect(response.statusCode).toBe(201);
      expect(mockWebhookService.createForOrganization).toHaveBeenCalledWith(
        'user-123',
        'org-123',
        expect.objectContaining({ name: 'Org Webhook' })
      );
    });
  });

  describe('POST /api/organizations/:orgId/webhooks/:webhookId/test', () => {
    it('should send a test delivery', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/api/organizations/org-123/webhooks/wh-123/test',
      });

      expect(response.statusCode).toBe(200);
      expect(mockWebhookService.testDeliveryForOrganization).toHaveBeenCalledWith(
        'org-123',
        'wh-123'
      );
    });
  });

  describe('GET /api/organizations/:orgId/webhooks/:webhookId/deliveries', () => {
    it('should return organization webhook deliveries', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/api/organizations/org-123/webhooks/wh-123/deliveries?limit=10',
      });

      expect(response.statusCode).toBe(200);
      expect(mockWebhookService.listDeliveriesForOrganization).toHaveBeenCalledWith(
        'org-123',
        'wh-123',
        { page: undefined, limit: 10 }
      );
    });

    it('should surface organization lookup failures', async () => {
      mockOrganizationService.getOrganization.mockRejectedValue(
        new OrganizationError('Not found', 'ORG_NOT_FOUND', 404)
      );

      const response = await app.inject({
        method: 'GET',
        url: '/api/organizations/org-missing/webhooks/wh-123/deliveries',
      });

      expect(response.statusCode).toBe(404);
    });
  });
});
