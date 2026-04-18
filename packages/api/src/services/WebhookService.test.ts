/**
 * WebhookService Tests
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { WebhookService, WebhookErrors } from './WebhookService.js';
import type { SafeWebhook, SafeWebhookDelivery } from '../repositories/WebhookRepository.js';

// ─── Mock helpers ────────────────────────────────────────────────────────────

const createMockWebhook = (overrides: Partial<SafeWebhook> = {}): SafeWebhook => ({
  id: 'wh-123',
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
  ...overrides,
});

const createMockDelivery = (overrides: Partial<SafeWebhookDelivery> = {}): SafeWebhookDelivery => ({
  id: 'del-123',
  webhookId: 'wh-123',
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
  ...overrides,
});

const createMockRepo = () => ({
  create: vi.fn().mockResolvedValue(createMockWebhook()),
  findById: vi.fn().mockResolvedValue(createMockWebhook()),
  list: vi.fn().mockResolvedValue({
    data: [createMockWebhook()],
    pagination: {
      page: 1,
      limit: 20,
      total: 1,
      totalPages: 1,
      hasNext: false,
      hasPrevious: false,
    },
  }),
  countByUser: vi.fn().mockResolvedValue(0),
  countByOrganization: vi.fn().mockResolvedValue(0),
  update: vi.fn().mockResolvedValue(createMockWebhook()),
  softDelete: vi.fn().mockResolvedValue(true),
  findMatchingWebhooks: vi.fn().mockResolvedValue([createMockWebhook()]),
  findMatchingOrganizationWebhooks: vi.fn().mockResolvedValue([]),
  incrementDeliveryStats: vi.fn().mockResolvedValue(undefined),
  recordCircuitBreakerFailure: vi.fn().mockResolvedValue(false),
  resetCircuitBreaker: vi.fn().mockResolvedValue(undefined),
  createDelivery: vi.fn().mockResolvedValue(createMockDelivery()),
  updateDelivery: vi.fn().mockResolvedValue(undefined),
  listDeliveries: vi.fn().mockResolvedValue({
    data: [createMockDelivery()],
    pagination: {
      page: 1,
      limit: 20,
      total: 1,
      totalPages: 1,
      hasNext: false,
      hasPrevious: false,
    },
  }),
  findDeliveryById: vi.fn().mockResolvedValue(createMockDelivery()),
});

// ─── Tests ───────────────────────────────────────────────────────────────────

describe('WebhookService', () => {
  let service: WebhookService;
  let mockRepo: ReturnType<typeof createMockRepo>;

  beforeEach(() => {
    vi.clearAllMocks();
    mockRepo = createMockRepo();
    service = new WebhookService(mockRepo as any);
  });

  // ── create ───────────────────────────────────────────────────────────────

  describe('create', () => {
    it('should create a webhook with valid input', async () => {
      const result = await service.create('user-123', {
        name: 'My Webhook',
        url: 'https://example.com/webhook',
        events: ['run.passed'],
      });

      expect(result.id).toBe('wh-123');
      expect(mockRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'user-123', name: 'My Webhook' })
      );
    });

    it('should auto-generate secret when not provided', async () => {
      await service.create('user-123', {
        name: 'My Webhook',
        url: 'https://example.com/webhook',
      });

      const callArg = mockRepo.create.mock.calls[0][0];
      expect(typeof callArg.secret).toBe('string');
      expect(callArg.secret.length).toBe(64); // 32 bytes hex
    });

    it('should use provided secret', async () => {
      await service.create('user-123', {
        name: 'My Webhook',
        url: 'https://example.com/webhook',
        secret: 'my-custom-secret-12345678',
      });

      const callArg = mockRepo.create.mock.calls[0][0];
      expect(callArg.secret).toBe('my-custom-secret-12345678');
    });

    it('should throw INVALID_URL for non-http/https URL', async () => {
      await expect(
        service.create('user-123', { name: 'My Webhook', url: 'ftp://example.com/webhook' })
      ).rejects.toThrow();
    });

    it('should throw LIMIT_EXCEEDED when user has 20 webhooks', async () => {
      mockRepo.countByUser.mockResolvedValue(20);

      await expect(
        service.create('user-123', { name: 'My Webhook', url: 'https://example.com/webhook' })
      ).rejects.toMatchObject({ code: 'LIMIT_EXCEEDED' });
    });

    it('should throw ZodError for invalid event type', async () => {
      await expect(
        service.create('user-123', {
          name: 'My Webhook',
          url: 'https://example.com/webhook',
          events: ['not.a.real.event'],
        })
      ).rejects.toThrow();
    });

    it('should throw ZodError when name is empty', async () => {
      await expect(
        service.create('user-123', { name: '', url: 'https://example.com/webhook' })
      ).rejects.toThrow();
    });

    it('should create an organization webhook', async () => {
      await service.createForOrganization('user-123', 'org-123', {
        name: 'Org Webhook',
        url: 'https://example.com/org-webhook',
      });

      expect(mockRepo.countByOrganization).toHaveBeenCalledWith('org-123');
      expect(mockRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'user-123', orgId: 'org-123', name: 'Org Webhook' })
      );
    });
  });

  // ── list ─────────────────────────────────────────────────────────────────

  describe('list', () => {
    it('should call repo.list with userId', async () => {
      await service.list('user-123');

      expect(mockRepo.list).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'user-123' }),
        undefined
      );
    });

    it('should pass status filter', async () => {
      await service.list('user-123', { status: 'active' });

      expect(mockRepo.list).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'active' }),
        undefined
      );
    });
  });

  // ── getById ──────────────────────────────────────────────────────────────

  describe('getById', () => {
    it('should return webhook for correct user', async () => {
      const result = await service.getById('user-123', 'wh-123');
      expect(result.id).toBe('wh-123');
    });

    it('should throw NOT_FOUND when webhook does not exist', async () => {
      mockRepo.findById.mockResolvedValue(null);

      await expect(service.getById('user-123', 'wh-unknown')).rejects.toMatchObject({
        code: 'WEBHOOK_NOT_FOUND',
      });
    });

    it('should throw NOT_AUTHORIZED for wrong user', async () => {
      mockRepo.findById.mockResolvedValue(createMockWebhook({ userId: 'other-user' }));

      await expect(service.getById('user-123', 'wh-123')).rejects.toMatchObject({
        code: 'NOT_AUTHORIZED',
      });
    });

    it('should throw NOT_AUTHORIZED when accessed through personal scope for an org webhook', async () => {
      mockRepo.findById.mockResolvedValue(createMockWebhook({ orgId: 'org-123' }));

      await expect(service.getById('user-123', 'wh-123')).rejects.toMatchObject({
        code: 'NOT_AUTHORIZED',
      });
    });

    it('should return an org webhook for the matching organization scope', async () => {
      mockRepo.findById.mockResolvedValue(createMockWebhook({ orgId: 'org-123' }));

      const result = await service.getByIdForOrganization('org-123', 'wh-123');

      expect(result.id).toBe('wh-123');
    });
  });

  // ── update ───────────────────────────────────────────────────────────────

  describe('update', () => {
    it('should update webhook fields', async () => {
      const result = await service.update('user-123', 'wh-123', { name: 'Renamed' });

      expect(result.id).toBe('wh-123');
      expect(mockRepo.update).toHaveBeenCalled();
    });

    it('should throw NOT_FOUND when webhook does not exist', async () => {
      mockRepo.findById.mockResolvedValue(null);

      await expect(service.update('user-123', 'wh-123', { name: 'New' })).rejects.toMatchObject({
        code: 'WEBHOOK_NOT_FOUND',
      });
    });

    it('should throw NOT_AUTHORIZED for wrong user', async () => {
      mockRepo.findById.mockResolvedValue(createMockWebhook({ userId: 'other-user' }));

      await expect(service.update('user-123', 'wh-123', { name: 'Renamed' })).rejects.toMatchObject(
        {
          code: 'NOT_AUTHORIZED',
        }
      );
    });

    it('should accept status change to paused', async () => {
      await service.update('user-123', 'wh-123', { status: 'paused' });

      expect(mockRepo.update).toHaveBeenCalledWith(
        'wh-123',
        expect.objectContaining({ status: 'paused' })
      );
    });
  });

  // ── delete ───────────────────────────────────────────────────────────────

  describe('delete', () => {
    it('should soft delete a webhook', async () => {
      await service.delete('user-123', 'wh-123');
      expect(mockRepo.softDelete).toHaveBeenCalledWith('wh-123');
    });

    it('should throw NOT_FOUND if not found', async () => {
      mockRepo.findById.mockResolvedValue(null);
      await expect(service.delete('user-123', 'wh-123')).rejects.toMatchObject({
        code: 'WEBHOOK_NOT_FOUND',
      });
    });

    it('should throw NOT_AUTHORIZED for wrong user', async () => {
      mockRepo.findById.mockResolvedValue(createMockWebhook({ userId: 'other-user' }));
      await expect(service.delete('user-123', 'wh-123')).rejects.toMatchObject({
        code: 'NOT_AUTHORIZED',
      });
    });
  });

  // ── testDelivery ─────────────────────────────────────────────────────────

  describe('testDelivery', () => {
    it('should throw NOT_FOUND if webhook does not exist', async () => {
      mockRepo.findById.mockResolvedValue(null);
      await expect(service.testDelivery('user-123', 'wh-123')).rejects.toMatchObject({
        code: 'WEBHOOK_NOT_FOUND',
      });
    });

    it('should throw NOT_AUTHORIZED for wrong user', async () => {
      mockRepo.findById.mockResolvedValue(createMockWebhook({ userId: 'other-user' }));
      await expect(service.testDelivery('user-123', 'wh-123')).rejects.toMatchObject({
        code: 'NOT_AUTHORIZED',
      });
    });

    it('should attempt HTTP delivery', async () => {
      const mockResponse = {
        status: 200,
        text: vi.fn().mockResolvedValue('ok'),
        headers: { forEach: vi.fn() },
      };
      global.fetch = vi.fn().mockResolvedValue(mockResponse);

      await service.testDelivery('user-123', 'wh-123');

      expect(global.fetch).toHaveBeenCalledWith(
        'https://example.com/webhook',
        expect.objectContaining({ method: 'POST' })
      );
    });

    it('should send ping payload data without a nested event envelope', async () => {
      let capturedBody = '';
      global.fetch = vi.fn().mockImplementation((_url: string, opts: RequestInit) => {
        capturedBody = String(opts.body ?? '');
        return Promise.resolve({
          status: 200,
          text: vi.fn().mockResolvedValue('ok'),
          headers: { forEach: vi.fn() },
        });
      });

      await service.testDelivery('user-123', 'wh-123');

      const parsedBody = JSON.parse(capturedBody) as {
        event: string;
        data: { webhookId: string; message: string };
      };

      expect(parsedBody.event).toBe('ping');
      expect(parsedBody.data.webhookId).toBe('wh-123');
      expect(parsedBody.data.message).toBe('This is a test delivery from SaveAction');
    });
  });

  // ── HMAC signature ───────────────────────────────────────────────────────

  describe('HMAC signature', () => {
    it('should send X-SaveAction-Signature header with sha256= prefix', async () => {
      let capturedHeaders: Record<string, string> = {};
      global.fetch = vi.fn().mockImplementation((_url: string, opts: RequestInit) => {
        capturedHeaders = opts.headers as Record<string, string>;
        return Promise.resolve({
          status: 200,
          text: vi.fn().mockResolvedValue(''),
          headers: { forEach: vi.fn() },
        });
      });

      await service.testDelivery('user-123', 'wh-123');

      expect(capturedHeaders['X-SaveAction-Signature']).toMatch(/^sha256=[0-9a-f]{64}$/);
    });

    it('should send X-SaveAction-Event and X-SaveAction-Delivery headers', async () => {
      let capturedHeaders: Record<string, string> = {};
      global.fetch = vi.fn().mockImplementation((_url: string, opts: RequestInit) => {
        capturedHeaders = opts.headers as Record<string, string>;
        return Promise.resolve({
          status: 200,
          text: vi.fn().mockResolvedValue(''),
          headers: { forEach: vi.fn() },
        });
      });

      await service.testDelivery('user-123', 'wh-123');

      expect(capturedHeaders['X-SaveAction-Event']).toBe('ping');
      expect(capturedHeaders['X-SaveAction-Delivery']).toBeDefined();
    });
  });

  // ── dispatchEvent ────────────────────────────────────────────────────────

  describe('dispatchEvent', () => {
    it('should find matching webhooks and attempt delivery', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        status: 200,
        text: vi.fn().mockResolvedValue(''),
        headers: { forEach: vi.fn() },
      });

      service.dispatchEvent('user-123', 'run.passed', 'run-456', { run: { id: 'run-456' } });

      // Give setTimeout/async a tick
      await new Promise((r) => setTimeout(r, 0));

      expect(mockRepo.findMatchingWebhooks).toHaveBeenCalledWith('user-123', 'run.passed');
    });

    it('should swallow errors without throwing', async () => {
      mockRepo.findMatchingWebhooks.mockRejectedValue(new Error('DB error'));

      // Should not throw even if the repo call fails
      expect(() => {
        service.dispatchEvent('user-123', 'run.passed', 'run-456', {});
      }).not.toThrow();
    });

    it('should dispatch to organization webhooks when org scope is provided', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        status: 200,
        text: vi.fn().mockResolvedValue(''),
        headers: { forEach: vi.fn() },
      });

      service.dispatchScopedEvent(
        { userId: 'user-123', orgId: 'org-123' },
        'run.passed',
        'run-456',
        { run: { id: 'run-456' } }
      );

      await new Promise((r) => setTimeout(r, 0));

      expect(mockRepo.findMatchingWebhooks).toHaveBeenCalledWith('user-123', 'run.passed');
      expect(mockRepo.findMatchingOrganizationWebhooks).toHaveBeenCalledWith(
        'org-123',
        'run.passed'
      );
    });
  });

  // ── delivery: success path ────────────────────────────────────────────────

  describe('_deliver success path (via testDelivery)', () => {
    it('should update delivery record with success=true on 2xx', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        status: 200,
        text: vi.fn().mockResolvedValue('{"ok":true}'),
        headers: { forEach: vi.fn() },
      });

      await service.testDelivery('user-123', 'wh-123');

      expect(mockRepo.updateDelivery).toHaveBeenCalledWith(
        'del-123',
        expect.objectContaining({ success: true, responseCode: '200' })
      );
      expect(mockRepo.incrementDeliveryStats).toHaveBeenCalledWith('wh-123', true);
      expect(mockRepo.resetCircuitBreaker).toHaveBeenCalledWith('wh-123');
    });

    it('should update delivery with failure on non-2xx', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        status: 500,
        text: vi.fn().mockResolvedValue('error'),
        headers: { forEach: vi.fn() },
      });

      await service.testDelivery('user-123', 'wh-123');

      expect(mockRepo.updateDelivery).toHaveBeenCalledWith(
        'del-123',
        expect.objectContaining({ success: false, responseCode: '500' })
      );
      expect(mockRepo.incrementDeliveryStats).toHaveBeenCalledWith('wh-123', false);
      expect(mockRepo.recordCircuitBreakerFailure).toHaveBeenCalledWith(
        'wh-123',
        expect.any(String)
      );
    });

    it('should update delivery with error on network failure', async () => {
      global.fetch = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'));

      await service.testDelivery('user-123', 'wh-123');

      expect(mockRepo.updateDelivery).toHaveBeenCalledWith(
        'del-123',
        expect.objectContaining({ success: false, errorMessage: 'ECONNREFUSED' })
      );
    });
  });

  // ── circuit breaker ───────────────────────────────────────────────────────

  describe('circuit breaker', () => {
    it('should call recordCircuitBreakerFailure on failed delivery', async () => {
      global.fetch = vi.fn().mockRejectedValue(new Error('Connection refused'));

      await service.testDelivery('user-123', 'wh-123');

      expect(mockRepo.recordCircuitBreakerFailure).toHaveBeenCalledWith(
        'wh-123',
        expect.any(String)
      );
    });

    it('should call resetCircuitBreaker on successful delivery', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        status: 201,
        text: vi.fn().mockResolvedValue(''),
        headers: { forEach: vi.fn() },
      });

      await service.testDelivery('user-123', 'wh-123');

      expect(mockRepo.resetCircuitBreaker).toHaveBeenCalledWith('wh-123');
    });
  });

  // ── listDeliveries ────────────────────────────────────────────────────────

  describe('listDeliveries', () => {
    it('should return deliveries for authorized user', async () => {
      const result = await service.listDeliveries('user-123', 'wh-123');
      expect(result.data).toHaveLength(1);
    });

    it('should throw NOT_FOUND if webhook missing', async () => {
      mockRepo.findById.mockResolvedValue(null);
      await expect(service.listDeliveries('user-123', 'wh-123')).rejects.toMatchObject({
        code: 'WEBHOOK_NOT_FOUND',
      });
    });

    it('should throw NOT_AUTHORIZED for wrong user', async () => {
      mockRepo.findById.mockResolvedValue(createMockWebhook({ userId: 'other-user' }));
      await expect(service.listDeliveries('user-123', 'wh-123')).rejects.toMatchObject({
        code: 'NOT_AUTHORIZED',
      });
    });
  });

  // ── redeliver ────────────────────────────────────────────────────────────

  describe('redeliver', () => {
    it('should attempt delivery with incremented attempt number', async () => {
      mockRepo.findDeliveryById.mockResolvedValue(createMockDelivery({ attemptNumber: 2 }));
      global.fetch = vi.fn().mockResolvedValue({
        status: 200,
        text: vi.fn().mockResolvedValue(''),
        headers: { forEach: vi.fn() },
      });

      await service.redeliver('user-123', 'wh-123', 'del-123');

      expect(mockRepo.createDelivery).toHaveBeenCalledWith(
        expect.objectContaining({ attemptNumber: '3' }) // original attempt 2 → new attempt 3
      );
    });

    it('should throw DELIVERY_NOT_FOUND when delivery missing', async () => {
      mockRepo.findDeliveryById.mockResolvedValue(null);
      await expect(service.redeliver('user-123', 'wh-123', 'del-unknown')).rejects.toMatchObject({
        code: 'DELIVERY_NOT_FOUND',
      });
    });
  });
});
