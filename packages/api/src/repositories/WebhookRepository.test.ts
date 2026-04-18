/**
 * WebhookRepository Tests
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { WebhookRepository } from './WebhookRepository.js';
import type { WebhookStatus } from '../db/schema/webhooks.js';

// ─── Mock helpers ────────────────────────────────────────────────────────────

const createMockWebhook = (overrides: Record<string, unknown> = {}) => ({
  id: 'wh-123',
  userId: 'user-123',
  orgId: null,
  name: 'My Webhook',
  url: 'https://example.com/webhook',
  secret: 'secret-abc',
  description: null,
  status: 'active' as WebhookStatus,
  events: ['run.passed', 'run.failed'],
  recordingIds: null,
  filterTags: null,
  customHeaders: null,
  verifySsl: true,
  maxRetries: '3',
  retryDelayMs: '1000',
  timeoutMs: '10000',
  consecutiveFailures: '0',
  suspendAfterFailures: '10',
  suspendedAt: null,
  suspendedReason: null,
  totalDeliveries: '5',
  successfulDeliveries: '4',
  failedDeliveries: '1',
  lastDeliveryAt: new Date('2026-04-04T10:00:00Z'),
  lastDeliveryStatus: 'success',
  lastResponseCode: '200',
  lastErrorMessage: null,
  rateLimitPerMinute: '60',
  deliveriesThisMinute: '0',
  minuteResetAt: null,
  deletedAt: null,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-04-04T10:00:00Z'),
  ...overrides,
});

const createMockDelivery = (overrides: Record<string, unknown> = {}) => ({
  id: 'del-123',
  webhookId: 'wh-123',
  eventType: 'run.passed',
  eventId: 'run-456',
  payload: { run: { id: 'run-456', status: 'passed' } },
  success: true,
  attemptNumber: '1',
  requestUrl: 'https://example.com/webhook',
  requestHeaders: { 'Content-Type': 'application/json' },
  responseCode: '200',
  responseHeaders: { 'Content-Type': 'application/json' },
  responseBody: '{"ok":true}',
  responseTimeMs: '142',
  errorMessage: null,
  errorCode: null,
  deliveredAt: new Date('2026-04-04T10:00:00Z'),
  willRetryAt: null,
  ...overrides,
});

const createMockDb = () => {
  const mockWebhook = createMockWebhook();
  const mockDelivery = createMockDelivery();

  const mockSelectChain = {
    from: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValue([mockWebhook]),
    orderBy: vi.fn().mockReturnThis(),
    offset: vi.fn().mockResolvedValue([mockWebhook]),
  };

  return {
    _mockWebhook: mockWebhook,
    _mockDelivery: mockDelivery,
    insert: vi.fn().mockReturnValue({
      values: vi.fn().mockReturnValue({
        returning: vi.fn().mockImplementation(async () => [mockWebhook]),
      }),
    }),
    insertDelivery: vi.fn().mockReturnValue({
      values: vi.fn().mockReturnValue({
        returning: vi.fn().mockResolvedValue([mockDelivery]),
      }),
    }),
    select: vi.fn().mockReturnValue(mockSelectChain),
    update: vi.fn().mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([mockWebhook]),
        }),
      }),
    }),
  };
};

// ─── Tests ───────────────────────────────────────────────────────────────────

describe('WebhookRepository', () => {
  let repository: WebhookRepository;
  let mockDb: ReturnType<typeof createMockDb>;

  beforeEach(() => {
    mockDb = createMockDb();
    repository = new WebhookRepository(mockDb as unknown as import('../db/index.js').Database);
  });

  // ── create ──────────────────────────────────────────────────────────────

  describe('create', () => {
    it('should create a webhook and return a SafeWebhook', async () => {
      const result = await repository.create({
        userId: 'user-123',
        name: 'My Webhook',
        url: 'https://example.com/webhook',
        secret: 'secret-abc',
        events: ['run.passed'],
      });

      expect(result.id).toBe('wh-123');
      expect(result.name).toBe('My Webhook');
      expect(result.maxRetries).toBe(3); // parsed from varchar
      expect(result.retryDelayMs).toBe(1000);
      expect(result.timeoutMs).toBe(10000);
      expect(result.consecutiveFailures).toBe(0);
      expect(mockDb.insert).toHaveBeenCalled();
    });

    it('should apply default values for optional fields', async () => {
      const result = await repository.create({
        userId: 'user-123',
        name: 'My Webhook',
        url: 'https://example.com/webhook',
        secret: 'secret-abc',
      });

      expect(result).toBeDefined();
      expect(result.status).toBe('active');
    });
  });

  // ── findById ────────────────────────────────────────────────────────────

  describe('findById', () => {
    it('should return null when not found', async () => {
      mockDb.select().from.mockReturnThis();
      mockDb
        .select()
        .from()
        .where.mockReturnValue({ limit: vi.fn().mockResolvedValue([]) });

      const result = await repository.findById('unknown-id');
      expect(result).toBeNull();
    });

    it('should return a SafeWebhook when found', async () => {
      const result = await repository.findById('wh-123');
      expect(result?.id).toBe('wh-123');
      expect(result?.totalDeliveries).toBe(5); // parsed int
      expect(result?.successfulDeliveries).toBe(4);
      expect(result?.failedDeliveries).toBe(1);
    });
  });

  // ── countByUser ─────────────────────────────────────────────────────────

  describe('countByUser', () => {
    it('should return zero count on empty result', async () => {
      mockDb.select().from.mockReturnValue({
        where: vi.fn().mockResolvedValue([{ count: '0' }]),
      });

      const count = await repository.countByUser('user-123');
      expect(count).toBe(0);
    });
  });

  // ── update ──────────────────────────────────────────────────────────────

  describe('update', () => {
    it('should update webhook fields', async () => {
      const result = await repository.update('wh-123', { name: 'Renamed' });

      expect(result?.id).toBe('wh-123');
      expect(mockDb.update).toHaveBeenCalled();
    });

    it('should return updated record with parsed numbers', async () => {
      const webhook = createMockWebhook({ maxRetries: '5' });
      mockDb
        .update()
        .set()
        .where.mockReturnValue({
          returning: vi.fn().mockResolvedValue([webhook]),
        });

      const result = await repository.update('wh-123', { maxRetries: 5 });
      expect(result?.maxRetries).toBe(5);
    });

    it('should call findById when no fields to update', async () => {
      // findById is called internally when no fields provided
      const result = await repository.update('wh-123', {});
      expect(result).toBeDefined();
    });
  });

  // ── softDelete ──────────────────────────────────────────────────────────

  describe('softDelete', () => {
    it('should return true when webhook deleted', async () => {
      mockDb
        .update()
        .set()
        .where.mockReturnValue({
          returning: vi.fn().mockResolvedValue([{ id: 'wh-123' }]),
        });

      const result = await repository.softDelete('wh-123');
      expect(result).toBe(true);
    });

    it('should return false when webhook not found', async () => {
      mockDb
        .update()
        .set()
        .where.mockReturnValue({
          returning: vi.fn().mockResolvedValue([]),
        });

      const result = await repository.softDelete('wh-123');
      expect(result).toBe(false);
    });
  });

  // ── findMatchingWebhooks ─────────────────────────────────────────────────

  describe('findMatchingWebhooks', () => {
    it('should return webhooks subscribed to the given event', async () => {
      mockDb.select().from.mockReturnValue({
        where: vi.fn().mockResolvedValue([createMockWebhook({ events: ['run.passed'] })]),
      });

      const results = await repository.findMatchingWebhooks('user-123', 'run.passed');
      expect(results).toHaveLength(1);
    });

    it('should return webhooks with empty events array (subscribe to all)', async () => {
      mockDb.select().from.mockReturnValue({
        where: vi.fn().mockResolvedValue([createMockWebhook({ events: [] })]),
      });

      const results = await repository.findMatchingWebhooks('user-123', 'run.passed');
      expect(results).toHaveLength(1);
    });

    it('should filter out webhooks not subscribed to event', async () => {
      mockDb.select().from.mockReturnValue({
        where: vi.fn().mockResolvedValue([createMockWebhook({ events: ['recording.created'] })]),
      });

      const results = await repository.findMatchingWebhooks('user-123', 'run.passed');
      expect(results).toHaveLength(0);
    });
  });

  // ── incrementDeliveryStats ───────────────────────────────────────────────

  describe('incrementDeliveryStats', () => {
    it('should call update on success', async () => {
      await repository.incrementDeliveryStats('wh-123', true);
      expect(mockDb.update).toHaveBeenCalled();
    });

    it('should call update on failure', async () => {
      await repository.incrementDeliveryStats('wh-123', false);
      expect(mockDb.update).toHaveBeenCalled();
    });
  });

  // ── recordCircuitBreakerFailure ──────────────────────────────────────────

  describe('recordCircuitBreakerFailure', () => {
    it('should return false when below threshold', async () => {
      mockDb.select().from.mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi
            .fn()
            .mockResolvedValue([
              { consecutiveFailures: '3', suspendAfterFailures: '10', status: 'active' },
            ]),
        }),
      });

      const suspended = await repository.recordCircuitBreakerFailure('wh-123');
      expect(suspended).toBe(false);
    });

    it('should return true and suspend when threshold reached', async () => {
      mockDb.select().from.mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi
            .fn()
            .mockResolvedValue([
              { consecutiveFailures: '9', suspendAfterFailures: '10', status: 'active' },
            ]),
        }),
      });

      const suspended = await repository.recordCircuitBreakerFailure(
        'wh-123',
        'Connection refused'
      );
      expect(suspended).toBe(true);
      expect(mockDb.update).toHaveBeenCalled();
    });

    it('should return false when webhook not found', async () => {
      mockDb.select().from.mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([]),
        }),
      });

      const suspended = await repository.recordCircuitBreakerFailure('wh-123');
      expect(suspended).toBe(false);
    });
  });

  // ── resetCircuitBreaker ──────────────────────────────────────────────────

  describe('resetCircuitBreaker', () => {
    it('should call update to zero consecutiveFailures', async () => {
      await repository.resetCircuitBreaker('wh-123');
      expect(mockDb.update).toHaveBeenCalled();
    });
  });

  // ── listDeliveries ───────────────────────────────────────────────────────

  describe('listDeliveries', () => {
    it('should return paginated deliveries', async () => {
      const delivery = createMockDelivery();
      mockDb.select().from.mockReturnValue({
        where: vi.fn().mockResolvedValue([{ count: '1' }]),
      });
      // Second call for actual rows - need chain with orderBy
      let callCount = 0;
      mockDb.select.mockImplementation(() => {
        callCount++;
        if (callCount % 2 === 0) {
          return {
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                orderBy: vi.fn().mockReturnValue({
                  limit: vi.fn().mockReturnValue({
                    offset: vi.fn().mockResolvedValue([delivery]),
                  }),
                }),
              }),
            }),
          };
        }
        return {
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([{ count: '1' }]),
          }),
        };
      });

      const result = await repository.listDeliveries('wh-123');
      expect(result.pagination).toBeDefined();
      expect(result.pagination.total).toBeGreaterThanOrEqual(0);
    });
  });

  // ── findDeliveryById ─────────────────────────────────────────────────────

  describe('findDeliveryById', () => {
    it('should return null when not found', async () => {
      mockDb.select().from.mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([]),
        }),
      });

      const result = await repository.findDeliveryById('wh-123', 'del-unknown');
      expect(result).toBeNull();
    });

    it('should return delivery with parsed fields', async () => {
      const delivery = createMockDelivery();
      mockDb.select().from.mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([delivery]),
        }),
      });

      const result = await repository.findDeliveryById('wh-123', 'del-123');
      expect(result?.id).toBe('del-123');
      expect(result?.responseTimeMs).toBe(142); // parsed int
      expect(result?.attemptNumber).toBe(1);
    });
  });
});
