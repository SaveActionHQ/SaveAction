/**
 * Webhook Service
 *
 * Business logic for webhook management and HTTP delivery.
 * - CRUD with Zod validation
 * - HMAC-SHA256 signed delivery
 * - Retry with linear backoff (setTimeout, no separate queue)
 * - Circuit breaker: auto-suspend after N consecutive failures
 */

import { z } from 'zod';
import { createHmac, randomBytes } from 'node:crypto';
import type {
  WebhookRepository,
  SafeWebhook,
  SafeWebhookDelivery,
  PaginatedResult,
  PaginationOptions,
} from '../repositories/WebhookRepository.js';

// ─── Errors ──────────────────────────────────────────────────────────────────

export class WebhookError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly statusCode: number = 400
  ) {
    super(message);
    this.name = 'WebhookError';
  }
}

export const WebhookErrors = {
  NOT_FOUND: new WebhookError('Webhook not found', 'WEBHOOK_NOT_FOUND', 404),
  NOT_AUTHORIZED: new WebhookError('Not authorized to access this webhook', 'NOT_AUTHORIZED', 403),
  INVALID_URL: new WebhookError(
    'Webhook URL must be a valid http or https URL',
    'INVALID_URL',
    400
  ),
  INVALID_EVENTS: new WebhookError('One or more event types are invalid', 'INVALID_EVENTS', 400),
  LIMIT_EXCEEDED: new WebhookError(
    'Maximum number of webhooks (20) reached',
    'LIMIT_EXCEEDED',
    429
  ),
  DELIVERY_NOT_FOUND: new WebhookError('Delivery record not found', 'DELIVERY_NOT_FOUND', 404),
} as const;

// ─── Zod schemas ─────────────────────────────────────────────────────────────

const VALID_EVENTS = [
  'run.started',
  'run.completed',
  'run.passed',
  'run.failed',
  'run.cancelled',
  'recording.created',
  'recording.updated',
  'recording.deleted',
  'schedule.triggered',
  'schedule.failed',
  'schedule.paused',
  'api_token.created',
  'api_token.expired',
] as const;

interface WebhookDispatchScope {
  userId?: string;
  orgId?: string | null;
}

export const createWebhookSchema = z.object({
  name: z.string().min(1).max(255),
  url: z.string().url().max(2048),
  description: z.string().max(1000).optional(),
  secret: z.string().min(8).max(255).optional(), // auto-generated if omitted
  events: z.array(z.enum(VALID_EVENTS)).optional(),
  customHeaders: z.record(z.string(), z.string()).optional(),
  maxRetries: z.number().int().min(0).max(10).optional(),
  retryDelayMs: z.number().int().min(100).max(60000).optional(),
  timeoutMs: z.number().int().min(1000).max(60000).optional(),
  suspendAfterFailures: z.number().int().min(1).max(100).optional(),
});

export const updateWebhookSchema = createWebhookSchema.partial().extend({
  status: z.enum(['active', 'paused', 'disabled']).optional(),
});

export type CreateWebhookInput = z.infer<typeof createWebhookSchema>;
export type UpdateWebhookInput = z.infer<typeof updateWebhookSchema>;

// ─── Run event payload (for dispatch from testRunProcessor) ───────────────────

export interface WebhookRunPayload {
  run: {
    id: string;
    status: string;
    durationMs?: number;
    actionsExecuted?: number;
    actionsFailed?: number;
    assertionsPassed?: number;
    assertionsFailed?: number;
    browser?: string;
    createdAt?: Date | string;
    completedAt?: Date | string;
  };
  test?: { id: string; name: string } | null;
  project?: { id: string; name: string } | null;
}

// ─── Service ─────────────────────────────────────────────────────────────────

const MAX_WEBHOOKS_PER_SCOPE = 20;

export class WebhookService {
  constructor(private readonly repo: WebhookRepository) {}

  // ── CRUD ──────────────────────────────────────────────────────────────────

  async create(userId: string, input: unknown): Promise<SafeWebhook> {
    const data = createWebhookSchema.parse(input);

    // Validate URL scheme
    const urlObj = new URL(data.url);
    if (urlObj.protocol !== 'http:' && urlObj.protocol !== 'https:') {
      throw WebhookErrors.INVALID_URL;
    }

    // Enforce per-scope limit for personal webhooks
    const count = await this.repo.countByUser(userId);
    if (count >= MAX_WEBHOOKS_PER_SCOPE) {
      throw WebhookErrors.LIMIT_EXCEEDED;
    }

    const secret = data.secret ?? randomBytes(32).toString('hex');

    return this.repo.create({
      userId,
      name: data.name,
      url: data.url,
      secret,
      description: data.description,
      events: data.events ? [...data.events] : [],
      customHeaders: data.customHeaders,
      maxRetries: data.maxRetries,
      retryDelayMs: data.retryDelayMs,
      timeoutMs: data.timeoutMs,
      suspendAfterFailures: data.suspendAfterFailures,
    });
  }

  async createForOrganization(userId: string, orgId: string, input: unknown): Promise<SafeWebhook> {
    const data = createWebhookSchema.parse(input);

    const urlObj = new URL(data.url);
    if (urlObj.protocol !== 'http:' && urlObj.protocol !== 'https:') {
      throw WebhookErrors.INVALID_URL;
    }

    const count = await this.repo.countByOrganization(orgId);
    if (count >= MAX_WEBHOOKS_PER_SCOPE) {
      throw WebhookErrors.LIMIT_EXCEEDED;
    }

    const secret = data.secret ?? randomBytes(32).toString('hex');

    return this.repo.create({
      userId,
      orgId,
      name: data.name,
      url: data.url,
      secret,
      description: data.description,
      events: data.events ? [...data.events] : [],
      customHeaders: data.customHeaders,
      maxRetries: data.maxRetries,
      retryDelayMs: data.retryDelayMs,
      timeoutMs: data.timeoutMs,
      suspendAfterFailures: data.suspendAfterFailures,
    });
  }

  async list(
    userId: string,
    filters?: { status?: string },
    pagination?: PaginationOptions
  ): Promise<PaginatedResult<SafeWebhook>> {
    return this.repo.list(
      {
        userId,
        status: filters?.status as SafeWebhook['status'] | undefined,
      },
      pagination
    );
  }

  async listForOrganization(
    orgId: string,
    filters?: { status?: string },
    pagination?: PaginationOptions
  ): Promise<PaginatedResult<SafeWebhook>> {
    return this.repo.list(
      {
        orgId,
        status: filters?.status as SafeWebhook['status'] | undefined,
      },
      pagination
    );
  }

  async getById(userId: string, id: string): Promise<SafeWebhook> {
    const webhook = await this.repo.findById(id);
    if (!webhook) throw WebhookErrors.NOT_FOUND;
    if (webhook.orgId !== null || webhook.userId !== userId) {
      throw WebhookErrors.NOT_AUTHORIZED;
    }
    return webhook;
  }

  async getByIdForOrganization(orgId: string, id: string): Promise<SafeWebhook> {
    const webhook = await this.repo.findById(id);
    if (!webhook || webhook.orgId !== orgId) throw WebhookErrors.NOT_FOUND;
    return webhook;
  }

  async update(userId: string, id: string, input: unknown): Promise<SafeWebhook> {
    const data = updateWebhookSchema.parse(input);

    // Validate URL if provided
    if (data.url) {
      const urlObj = new URL(data.url);
      if (urlObj.protocol !== 'http:' && urlObj.protocol !== 'https:') {
        throw WebhookErrors.INVALID_URL;
      }
    }

    const existing = await this.repo.findById(id);
    if (!existing) throw WebhookErrors.NOT_FOUND;
    if (existing.orgId !== null || existing.userId !== userId) {
      throw WebhookErrors.NOT_AUTHORIZED;
    }

    const updated = await this.repo.update(id, {
      name: data.name,
      url: data.url,
      description: data.description,
      events: data.events ? [...data.events] : undefined,
      status: data.status,
      customHeaders: data.customHeaders,
      maxRetries: data.maxRetries,
      retryDelayMs: data.retryDelayMs,
      timeoutMs: data.timeoutMs,
      suspendAfterFailures: data.suspendAfterFailures,
    });

    if (!updated) throw WebhookErrors.NOT_FOUND;
    return updated;
  }

  async updateForOrganization(orgId: string, id: string, input: unknown): Promise<SafeWebhook> {
    const data = updateWebhookSchema.parse(input);

    if (data.url) {
      const urlObj = new URL(data.url);
      if (urlObj.protocol !== 'http:' && urlObj.protocol !== 'https:') {
        throw WebhookErrors.INVALID_URL;
      }
    }

    const existing = await this.repo.findById(id);
    if (!existing || existing.orgId !== orgId) throw WebhookErrors.NOT_FOUND;

    const updated = await this.repo.update(id, {
      name: data.name,
      url: data.url,
      description: data.description,
      events: data.events ? [...data.events] : undefined,
      status: data.status,
      customHeaders: data.customHeaders,
      maxRetries: data.maxRetries,
      retryDelayMs: data.retryDelayMs,
      timeoutMs: data.timeoutMs,
      suspendAfterFailures: data.suspendAfterFailures,
    });

    if (!updated) throw WebhookErrors.NOT_FOUND;
    return updated;
  }

  async delete(userId: string, id: string): Promise<void> {
    const existing = await this.repo.findById(id);
    if (!existing) throw WebhookErrors.NOT_FOUND;
    if (existing.orgId !== null || existing.userId !== userId) {
      throw WebhookErrors.NOT_AUTHORIZED;
    }

    await this.repo.softDelete(id);
  }

  async deleteForOrganization(orgId: string, id: string): Promise<void> {
    const existing = await this.repo.findById(id);
    if (!existing || existing.orgId !== orgId) throw WebhookErrors.NOT_FOUND;

    await this.repo.softDelete(id);
  }

  async listDeliveries(
    userId: string,
    webhookId: string,
    pagination?: PaginationOptions
  ): Promise<PaginatedResult<SafeWebhookDelivery>> {
    const webhook = await this.repo.findById(webhookId);
    if (!webhook) throw WebhookErrors.NOT_FOUND;
    if (webhook.orgId !== null || webhook.userId !== userId) {
      throw WebhookErrors.NOT_AUTHORIZED;
    }

    return this.repo.listDeliveries(webhookId, pagination);
  }

  async listDeliveriesForOrganization(
    orgId: string,
    webhookId: string,
    pagination?: PaginationOptions
  ): Promise<PaginatedResult<SafeWebhookDelivery>> {
    const webhook = await this.repo.findById(webhookId);
    if (!webhook || webhook.orgId !== orgId) throw WebhookErrors.NOT_FOUND;

    return this.repo.listDeliveries(webhookId, pagination);
  }

  async getDelivery(
    userId: string,
    webhookId: string,
    deliveryId: string
  ): Promise<SafeWebhookDelivery> {
    const webhook = await this.repo.findById(webhookId);
    if (!webhook) throw WebhookErrors.NOT_FOUND;
    if (webhook.orgId !== null || webhook.userId !== userId) {
      throw WebhookErrors.NOT_AUTHORIZED;
    }

    const delivery = await this.repo.findDeliveryById(webhookId, deliveryId);
    if (!delivery) throw WebhookErrors.DELIVERY_NOT_FOUND;
    return delivery;
  }

  async getDeliveryForOrganization(
    orgId: string,
    webhookId: string,
    deliveryId: string
  ): Promise<SafeWebhookDelivery> {
    const webhook = await this.repo.findById(webhookId);
    if (!webhook || webhook.orgId !== orgId) throw WebhookErrors.NOT_FOUND;

    const delivery = await this.repo.findDeliveryById(webhookId, deliveryId);
    if (!delivery) throw WebhookErrors.DELIVERY_NOT_FOUND;
    return delivery;
  }

  /**
   * Send a test "ping" delivery to a webhook URL (for UI "Test" button).
   * Does NOT retry on failure.
   */
  async testDelivery(userId: string, webhookId: string): Promise<SafeWebhookDelivery> {
    const webhook = await this.repo.findById(webhookId);
    if (!webhook) throw WebhookErrors.NOT_FOUND;
    if (webhook.orgId !== null || webhook.userId !== userId) {
      throw WebhookErrors.NOT_AUTHORIZED;
    }

    const payload = {
      id: randomBytes(8).toString('hex'),
      event: 'ping',
      createdAt: new Date().toISOString(),
      data: { webhookId, message: 'This is a test delivery from SaveAction' },
    };

    return this._deliver(webhook, 'ping', null, payload, 1, false);
  }

  async testDeliveryForOrganization(
    orgId: string,
    webhookId: string
  ): Promise<SafeWebhookDelivery> {
    const webhook = await this.repo.findById(webhookId);
    if (!webhook || webhook.orgId !== orgId) throw WebhookErrors.NOT_FOUND;

    const payload = {
      id: randomBytes(8).toString('hex'),
      event: 'ping',
      createdAt: new Date().toISOString(),
      data: { webhookId, message: 'This is a test delivery from SaveAction' },
    };

    return this._deliver(webhook, 'ping', null, payload, 1, false);
  }

  /**
   * Manually redeliver a specific delivery record.
   * Creates a new delivery record with incremented attempt number.
   */
  async redeliver(
    userId: string,
    webhookId: string,
    deliveryId: string
  ): Promise<SafeWebhookDelivery> {
    const webhook = await this.repo.findById(webhookId);
    if (!webhook) throw WebhookErrors.NOT_FOUND;
    if (webhook.orgId !== null || webhook.userId !== userId) {
      throw WebhookErrors.NOT_AUTHORIZED;
    }

    const original = await this.repo.findDeliveryById(webhookId, deliveryId);
    if (!original) throw WebhookErrors.DELIVERY_NOT_FOUND;

    return this._deliver(
      webhook,
      original.eventType,
      original.eventId,
      original.payload,
      original.attemptNumber + 1,
      false
    );
  }

  async redeliverForOrganization(
    orgId: string,
    webhookId: string,
    deliveryId: string
  ): Promise<SafeWebhookDelivery> {
    const webhook = await this.repo.findById(webhookId);
    if (!webhook || webhook.orgId !== orgId) throw WebhookErrors.NOT_FOUND;

    const original = await this.repo.findDeliveryById(webhookId, deliveryId);
    if (!original) throw WebhookErrors.DELIVERY_NOT_FOUND;

    return this._deliver(
      webhook,
      original.eventType,
      original.eventId,
      original.payload,
      original.attemptNumber + 1,
      false
    );
  }

  // ── Dispatch ──────────────────────────────────────────────────────────────

  /**
   * Dispatch an event to all matching webhooks for the provided scope.
   * Fire-and-forget: errors are swallowed so the caller is never blocked.
   */
  dispatchEvent(userId: string, eventType: string, eventId: string | null, payload: unknown): void {
    // Explicit fire-and-forget — intentionally not awaited
    void this._dispatchScopedEventAsync({ userId }, eventType, eventId, payload);
  }

  dispatchScopedEvent(
    scope: WebhookDispatchScope,
    eventType: string,
    eventId: string | null,
    payload: unknown
  ): void {
    void this._dispatchScopedEventAsync(scope, eventType, eventId, payload);
  }

  private async _dispatchScopedEventAsync(
    scope: WebhookDispatchScope,
    eventType: string,
    eventId: string | null,
    payload: unknown
  ): Promise<void> {
    try {
      const personalWebhooks = scope.userId
        ? await this.repo.findMatchingWebhooks(scope.userId, eventType)
        : [];
      const organizationWebhooks = scope.orgId
        ? await this.repo.findMatchingOrganizationWebhooks(scope.orgId, eventType)
        : [];
      const webhooks = [...personalWebhooks, ...organizationWebhooks];

      await Promise.allSettled(
        webhooks.map((webhook) => this._deliver(webhook, eventType, eventId, payload, 1, true))
      );
    } catch {
      // Never propagate dispatch errors
    }
  }

  // ── HTTP Delivery ─────────────────────────────────────────────────────────

  /**
   * Deliver a single payload to a single webhook URL.
   * Logs the result to webhook_deliveries table.
   * Optionally schedules a retry on failure.
   */
  private async _deliver(
    webhook: SafeWebhook,
    eventType: string,
    eventId: string | null,
    payload: unknown,
    attemptNumber: number,
    enableRetry: boolean
  ): Promise<SafeWebhookDelivery> {
    const deliveryId = randomBytes(16).toString('hex');
    const bodyObject = {
      id: deliveryId,
      event: eventType,
      createdAt: new Date().toISOString(),
      data: payload,
    };
    const bodyString = JSON.stringify(bodyObject);

    // Build HMAC-SHA256 signature
    const signature = `sha256=${createHmac('sha256', webhook.secret).update(bodyString).digest('hex')}`;

    // Merge custom headers (validate no header injection)
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-SaveAction-Signature': signature,
      'X-SaveAction-Event': eventType,
      'X-SaveAction-Delivery': deliveryId,
    };

    if (webhook.customHeaders) {
      for (const [key, value] of Object.entries(webhook.customHeaders)) {
        // Skip headers with newlines to prevent injection
        if (
          !key.includes('\n') &&
          !key.includes('\r') &&
          !value.includes('\n') &&
          !value.includes('\r')
        ) {
          headers[key] = value;
        }
      }
    }

    // Create delivery record (pending state with success=false initially)
    const delivery = await this.repo.createDelivery({
      webhookId: webhook.id,
      eventType,
      eventId: eventId ?? undefined,
      payload: bodyObject,
      success: false,
      attemptNumber: String(attemptNumber),
      requestUrl: webhook.url,
      requestHeaders: headers,
    });

    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => controller.abort(), webhook.timeoutMs);
    const startTime = Date.now();

    try {
      const response = await fetch(webhook.url, {
        method: 'POST',
        headers,
        body: bodyString,
        signal: controller.signal,
      });

      clearTimeout(timeoutHandle);
      const responseTimeMs = Date.now() - startTime;

      // Read body (truncate to 10KB)
      let responseBody: string | undefined;
      try {
        const rawBody = await response.text();
        responseBody = rawBody.length > 10240 ? rawBody.substring(0, 10240) + '…' : rawBody;
      } catch {
        // Ignore body read errors
      }

      // Collect response headers
      const responseHeaders: Record<string, string> = {};
      response.headers.forEach((value, key) => {
        responseHeaders[key] = value;
      });

      const success = response.status >= 200 && response.status < 300;

      await this.repo.updateDelivery(delivery.id, {
        success,
        responseCode: String(response.status),
        responseHeaders,
        responseBody,
        responseTimeMs,
      });

      await this.repo.incrementDeliveryStats(webhook.id, success);

      if (success) {
        await this.repo.resetCircuitBreaker(webhook.id);
      } else {
        await this.repo.recordCircuitBreakerFailure(webhook.id, `HTTP ${response.status}`);

        if (enableRetry && attemptNumber < webhook.maxRetries) {
          this._scheduleRetry(webhook, eventType, eventId, payload, attemptNumber + 1);
        }
      }

      // Return final delivery state
      return { ...delivery, success, responseCode: String(response.status), responseTimeMs };
    } catch (err) {
      clearTimeout(timeoutHandle);
      const responseTimeMs = Date.now() - startTime;
      const errorMessage =
        err instanceof Error
          ? err.name === 'AbortError'
            ? `Request timed out after ${webhook.timeoutMs}ms`
            : err.message
          : 'Unknown error';

      const errorCode =
        err instanceof Error && err.name === 'AbortError' ? 'ETIMEDOUT' : 'ECONNREFUSED';

      await this.repo.updateDelivery(delivery.id, {
        success: false,
        responseTimeMs,
        errorMessage,
        errorCode,
      });

      await this.repo.incrementDeliveryStats(webhook.id, false);
      await this.repo.recordCircuitBreakerFailure(webhook.id, errorMessage);

      if (enableRetry && attemptNumber < webhook.maxRetries) {
        this._scheduleRetry(webhook, eventType, eventId, payload, attemptNumber + 1);
      }

      return { ...delivery, success: false, errorMessage, responseTimeMs };
    }
  }

  private _scheduleRetry(
    webhook: SafeWebhook,
    eventType: string,
    eventId: string | null,
    payload: unknown,
    nextAttempt: number
  ): void {
    const delay = webhook.retryDelayMs * (nextAttempt - 1 || 1);
    setTimeout(() => {
      void this._deliver(webhook, eventType, eventId, payload, nextAttempt, true).catch(() => {
        /* retry errors are silently swallowed */
      });
    }, delay);
  }
}
