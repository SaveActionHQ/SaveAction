/**
 * Webhook Repository
 *
 * Data access layer for webhook CRUD and delivery logging.
 * Uses Drizzle ORM for type-safe queries.
 */

import { eq, and, isNull, desc, sql } from 'drizzle-orm';
import {
  webhooks,
  webhookDeliveries,
  type Webhook,
  type NewWebhook,
  type WebhookStatus,
  type WebhookDelivery,
  type NewWebhookDelivery,
} from '../db/schema/webhooks.js';
import type { Database } from '../db/index.js';

// ─── Interfaces ─────────────────────────────────────────────────────────────

export interface WebhookCreateData {
  userId: string;
  orgId?: string | null;
  name: string;
  url: string;
  secret: string;
  description?: string;
  events?: string[];
  customHeaders?: Record<string, string>;
  maxRetries?: number;
  retryDelayMs?: number;
  timeoutMs?: number;
  suspendAfterFailures?: number;
}

export interface WebhookUpdateData {
  name?: string;
  url?: string;
  description?: string;
  events?: string[];
  status?: WebhookStatus;
  customHeaders?: Record<string, string>;
  maxRetries?: number;
  retryDelayMs?: number;
  timeoutMs?: number;
  suspendAfterFailures?: number;
}

export interface WebhookListFilters {
  userId?: string;
  orgId?: string;
  status?: WebhookStatus;
}

export interface PaginationOptions {
  page?: number;
  limit?: number;
}

export interface PaginatedResult<T> {
  data: T[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNext: boolean;
    hasPrevious: boolean;
  };
}

/**
 * Safe webhook shape (numbers parsed from varchar columns)
 */
export interface SafeWebhook {
  id: string;
  userId: string;
  orgId: string | null;
  name: string;
  url: string;
  secret: string;
  description: string | null;
  status: WebhookStatus;
  events: string[] | null;
  customHeaders: Record<string, string> | null;
  maxRetries: number;
  retryDelayMs: number;
  timeoutMs: number;
  consecutiveFailures: number;
  suspendAfterFailures: number;
  suspendedAt: Date | null;
  suspendedReason: string | null;
  totalDeliveries: number;
  successfulDeliveries: number;
  failedDeliveries: number;
  lastDeliveryAt: Date | null;
  lastDeliveryStatus: string | null;
  lastResponseCode: string | null;
  lastErrorMessage: string | null;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Safe delivery shape (numbers parsed)
 */
export interface SafeWebhookDelivery {
  id: string;
  webhookId: string;
  eventType: string;
  eventId: string | null;
  payload: unknown;
  success: boolean;
  attemptNumber: number;
  requestUrl: string;
  requestHeaders: Record<string, string> | null;
  responseCode: string | null;
  responseHeaders: Record<string, string> | null;
  responseBody: string | null;
  responseTimeMs: number | null;
  errorMessage: string | null;
  errorCode: string | null;
  deliveredAt: Date;
  willRetryAt: Date | null;
}

// ─── Converters ──────────────────────────────────────────────────────────────

function toSafeWebhook(w: Webhook): SafeWebhook {
  return {
    id: w.id,
    userId: w.userId,
    orgId: w.orgId ?? null,
    name: w.name,
    url: w.url,
    secret: w.secret,
    description: w.description ?? null,
    status: w.status,
    events: (w.events as string[] | null) ?? null,
    customHeaders: (w.customHeaders as Record<string, string> | null) ?? null,
    maxRetries: parseInt(w.maxRetries ?? '3', 10),
    retryDelayMs: parseInt(w.retryDelayMs ?? '1000', 10),
    timeoutMs: parseInt(w.timeoutMs ?? '10000', 10),
    consecutiveFailures: parseInt(w.consecutiveFailures ?? '0', 10),
    suspendAfterFailures: parseInt(w.suspendAfterFailures ?? '10', 10),
    suspendedAt: w.suspendedAt ?? null,
    suspendedReason: w.suspendedReason ?? null,
    totalDeliveries: parseInt(w.totalDeliveries ?? '0', 10),
    successfulDeliveries: parseInt(w.successfulDeliveries ?? '0', 10),
    failedDeliveries: parseInt(w.failedDeliveries ?? '0', 10),
    lastDeliveryAt: w.lastDeliveryAt ?? null,
    lastDeliveryStatus: w.lastDeliveryStatus ?? null,
    lastResponseCode: w.lastResponseCode ?? null,
    lastErrorMessage: w.lastErrorMessage ?? null,
    deletedAt: w.deletedAt ?? null,
    createdAt: w.createdAt,
    updatedAt: w.updatedAt,
  };
}

function toSafeDelivery(d: WebhookDelivery): SafeWebhookDelivery {
  return {
    id: d.id,
    webhookId: d.webhookId,
    eventType: d.eventType,
    eventId: d.eventId ?? null,
    payload: d.payload ?? null,
    success: d.success,
    attemptNumber: parseInt(d.attemptNumber ?? '1', 10),
    requestUrl: d.requestUrl,
    requestHeaders: (d.requestHeaders as Record<string, string> | null) ?? null,
    responseCode: d.responseCode ?? null,
    responseHeaders: (d.responseHeaders as Record<string, string> | null) ?? null,
    responseBody: d.responseBody ?? null,
    responseTimeMs: d.responseTimeMs ? parseInt(d.responseTimeMs, 10) : null,
    errorMessage: d.errorMessage ?? null,
    errorCode: d.errorCode ?? null,
    deliveredAt: d.deliveredAt,
    willRetryAt: d.willRetryAt ?? null,
  };
}

// ─── Repository ──────────────────────────────────────────────────────────────

export class WebhookRepository {
  constructor(private readonly db: Database) {}

  private buildScopeCondition(scope: Pick<WebhookListFilters, 'userId' | 'orgId'>) {
    if (scope.orgId) {
      return eq(webhooks.orgId, scope.orgId);
    }

    if (scope.userId) {
      return and(eq(webhooks.userId, scope.userId), isNull(webhooks.orgId));
    }

    throw new Error('Webhook scope is required');
  }

  /**
   * Create a new webhook
   */
  async create(data: WebhookCreateData): Promise<SafeWebhook> {
    const newWebhook: NewWebhook = {
      userId: data.userId,
      orgId: data.orgId ?? null,
      name: data.name,
      url: data.url,
      secret: data.secret,
      description: data.description,
      events: data.events ?? [],
      customHeaders: data.customHeaders ?? null,
      maxRetries: String(data.maxRetries ?? 3),
      retryDelayMs: String(data.retryDelayMs ?? 1000),
      timeoutMs: String(data.timeoutMs ?? 10000),
      suspendAfterFailures: String(data.suspendAfterFailures ?? 10),
      status: 'active',
    };

    const [created] = await this.db.insert(webhooks).values(newWebhook).returning();
    return toSafeWebhook(created);
  }

  /**
   * Find webhook by ID (ownership enforced by caller or via userId param)
   */
  async findById(id: string): Promise<SafeWebhook | null> {
    const [webhook] = await this.db
      .select()
      .from(webhooks)
      .where(and(eq(webhooks.id, id), isNull(webhooks.deletedAt)))
      .limit(1);

    return webhook ? toSafeWebhook(webhook) : null;
  }

  /**
   * List webhooks for a user
   */
  async list(
    filters: WebhookListFilters,
    pagination?: PaginationOptions
  ): Promise<PaginatedResult<SafeWebhook>> {
    const page = pagination?.page ?? 1;
    const limit = Math.min(pagination?.limit ?? 20, 100);
    const offset = (page - 1) * limit;

    const conditions = [this.buildScopeCondition(filters), isNull(webhooks.deletedAt)];

    if (filters.status) {
      conditions.push(eq(webhooks.status, filters.status));
    }

    const whereClause = and(...conditions);

    const [countResult, rows] = await Promise.all([
      this.db
        .select({ count: sql<string>`COUNT(*)` })
        .from(webhooks)
        .where(whereClause),
      this.db
        .select()
        .from(webhooks)
        .where(whereClause)
        .orderBy(desc(webhooks.createdAt))
        .limit(limit)
        .offset(offset),
    ]);

    const total = parseInt(countResult[0]?.count ?? '0', 10);
    const totalPages = Math.ceil(total / limit);

    return {
      data: rows.map(toSafeWebhook),
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasNext: page < totalPages,
        hasPrevious: page > 1,
      },
    };
  }

  /**
   * Count active (non-deleted) webhooks for a user
   */
  async countByUser(userId: string): Promise<number> {
    const [result] = await this.db
      .select({ count: sql<string>`COUNT(*)` })
      .from(webhooks)
      .where(and(eq(webhooks.userId, userId), isNull(webhooks.orgId), isNull(webhooks.deletedAt)));

    return parseInt(result?.count ?? '0', 10);
  }

  /**
   * Count active (non-deleted) webhooks for an organization
   */
  async countByOrganization(orgId: string): Promise<number> {
    const [result] = await this.db
      .select({ count: sql<string>`COUNT(*)` })
      .from(webhooks)
      .where(and(eq(webhooks.orgId, orgId), isNull(webhooks.deletedAt)));

    return parseInt(result?.count ?? '0', 10);
  }

  /**
   * Update webhook
   */
  async update(id: string, data: WebhookUpdateData): Promise<SafeWebhook | null> {
    const updateValues: Partial<typeof webhooks.$inferInsert> = {};

    if (data.name !== undefined) updateValues.name = data.name;
    if (data.url !== undefined) updateValues.url = data.url;
    if (data.description !== undefined) updateValues.description = data.description;
    if (data.events !== undefined) updateValues.events = data.events;
    if (data.status !== undefined) updateValues.status = data.status;
    if (data.customHeaders !== undefined) updateValues.customHeaders = data.customHeaders;
    if (data.maxRetries !== undefined) updateValues.maxRetries = String(data.maxRetries);
    if (data.retryDelayMs !== undefined) updateValues.retryDelayMs = String(data.retryDelayMs);
    if (data.timeoutMs !== undefined) updateValues.timeoutMs = String(data.timeoutMs);
    if (data.suspendAfterFailures !== undefined)
      updateValues.suspendAfterFailures = String(data.suspendAfterFailures);

    if (Object.keys(updateValues).length === 0) {
      return this.findById(id);
    }

    const [updated] = await this.db
      .update(webhooks)
      .set(updateValues)
      .where(and(eq(webhooks.id, id), isNull(webhooks.deletedAt)))
      .returning();

    return updated ? toSafeWebhook(updated) : null;
  }

  /**
   * Soft delete a webhook
   */
  async softDelete(id: string): Promise<boolean> {
    const [deleted] = await this.db
      .update(webhooks)
      .set({ deletedAt: new Date() })
      .where(and(eq(webhooks.id, id), isNull(webhooks.deletedAt)))
      .returning({ id: webhooks.id });

    return !!deleted;
  }

  /**
   * Find all active webhooks for a user that subscribe to a given event type.
   * Used during event dispatch.
   */
  async findMatchingWebhooks(userId: string, eventType: string): Promise<SafeWebhook[]> {
    // Fetch active, non-deleted webhooks for user
    const rows = await this.db
      .select()
      .from(webhooks)
      .where(
        and(
          eq(webhooks.userId, userId),
          isNull(webhooks.orgId),
          eq(webhooks.status, 'active'),
          isNull(webhooks.deletedAt)
        )
      );

    // Filter in-process: events array contains eventType (or is empty = subscribe to all)
    return rows
      .filter((w) => {
        const events = w.events as string[] | null;
        if (!events || events.length === 0) return true;
        return events.includes(eventType);
      })
      .map(toSafeWebhook);
  }

  /**
   * Find all active webhooks for an organization that subscribe to a given event type.
   */
  async findMatchingOrganizationWebhooks(orgId: string, eventType: string): Promise<SafeWebhook[]> {
    const rows = await this.db
      .select()
      .from(webhooks)
      .where(
        and(eq(webhooks.orgId, orgId), eq(webhooks.status, 'active'), isNull(webhooks.deletedAt))
      );

    return rows
      .filter((w) => {
        const events = w.events as string[] | null;
        if (!events || events.length === 0) return true;
        return events.includes(eventType);
      })
      .map(toSafeWebhook);
  }

  /**
   * Increment delivery statistics atomically
   */
  async incrementDeliveryStats(webhookId: string, success: boolean): Promise<void> {
    const now = new Date();

    if (success) {
      await this.db
        .update(webhooks)
        .set({
          totalDeliveries: sql`(${webhooks.totalDeliveries}::int + 1)::text`,
          successfulDeliveries: sql`(${webhooks.successfulDeliveries}::int + 1)::text`,
          lastDeliveryAt: now,
          lastDeliveryStatus: 'success',
        })
        .where(eq(webhooks.id, webhookId));
    } else {
      await this.db
        .update(webhooks)
        .set({
          totalDeliveries: sql`(${webhooks.totalDeliveries}::int + 1)::text`,
          failedDeliveries: sql`(${webhooks.failedDeliveries}::int + 1)::text`,
          lastDeliveryAt: now,
          lastDeliveryStatus: 'failed',
        })
        .where(eq(webhooks.id, webhookId));
    }
  }

  /**
   * Record a delivery failure and potentially suspend the webhook (circuit breaker).
   * Returns true if the webhook was suspended.
   */
  async recordCircuitBreakerFailure(webhookId: string, errorMessage?: string): Promise<boolean> {
    // Fetch current state
    const [current] = await this.db
      .select({
        consecutiveFailures: webhooks.consecutiveFailures,
        suspendAfterFailures: webhooks.suspendAfterFailures,
        status: webhooks.status,
      })
      .from(webhooks)
      .where(eq(webhooks.id, webhookId))
      .limit(1);

    if (!current) return false;

    const newFailures = parseInt(current.consecutiveFailures ?? '0', 10) + 1;
    const threshold = parseInt(current.suspendAfterFailures ?? '10', 10);
    const shouldSuspend = newFailures >= threshold && current.status === 'active';

    if (shouldSuspend) {
      await this.db
        .update(webhooks)
        .set({
          consecutiveFailures: String(newFailures),
          status: 'suspended',
          suspendedAt: new Date(),
          suspendedReason:
            errorMessage ?? `Auto-suspended after ${newFailures} consecutive failures`,
          lastErrorMessage: errorMessage ?? null,
        })
        .where(eq(webhooks.id, webhookId));
      return true;
    }

    await this.db
      .update(webhooks)
      .set({
        consecutiveFailures: String(newFailures),
        lastErrorMessage: errorMessage ?? null,
      })
      .where(eq(webhooks.id, webhookId));

    return false;
  }

  /**
   * Reset circuit breaker on successful delivery
   */
  async resetCircuitBreaker(webhookId: string): Promise<void> {
    await this.db
      .update(webhooks)
      .set({ consecutiveFailures: '0' })
      .where(eq(webhooks.id, webhookId));
  }

  // ─── Delivery methods ───────────────────────────────────────────────────

  /**
   * Create a delivery record
   */
  async createDelivery(data: NewWebhookDelivery): Promise<SafeWebhookDelivery> {
    const [created] = await this.db.insert(webhookDeliveries).values(data).returning();
    return toSafeDelivery(created);
  }

  /**
   * Update a delivery record with response info
   */
  async updateDelivery(
    id: string,
    data: Partial<{
      success: boolean;
      responseCode: string;
      responseHeaders: Record<string, string>;
      responseBody: string;
      responseTimeMs: number;
      errorMessage: string;
      errorCode: string;
      willRetryAt: Date | null;
    }>
  ): Promise<void> {
    const values: Partial<typeof webhookDeliveries.$inferInsert> = {};

    if (data.success !== undefined) values.success = data.success;
    if (data.responseCode !== undefined) values.responseCode = data.responseCode;
    if (data.responseHeaders !== undefined) values.responseHeaders = data.responseHeaders;
    if (data.responseBody !== undefined) values.responseBody = data.responseBody;
    if (data.responseTimeMs !== undefined) values.responseTimeMs = String(data.responseTimeMs);
    if (data.errorMessage !== undefined) values.errorMessage = data.errorMessage;
    if (data.errorCode !== undefined) values.errorCode = data.errorCode;
    if ('willRetryAt' in data) values.willRetryAt = data.willRetryAt;

    if (Object.keys(values).length === 0) return;

    await this.db.update(webhookDeliveries).set(values).where(eq(webhookDeliveries.id, id));
  }

  /**
   * List deliveries for a webhook (paginated, newest first)
   */
  async listDeliveries(
    webhookId: string,
    pagination?: PaginationOptions
  ): Promise<PaginatedResult<SafeWebhookDelivery>> {
    const page = pagination?.page ?? 1;
    const limit = Math.min(pagination?.limit ?? 20, 100);
    const offset = (page - 1) * limit;

    const whereClause = eq(webhookDeliveries.webhookId, webhookId);

    const [countResult, rows] = await Promise.all([
      this.db
        .select({ count: sql<string>`COUNT(*)` })
        .from(webhookDeliveries)
        .where(whereClause),
      this.db
        .select()
        .from(webhookDeliveries)
        .where(whereClause)
        .orderBy(desc(webhookDeliveries.deliveredAt))
        .limit(limit)
        .offset(offset),
    ]);

    const total = parseInt(countResult[0]?.count ?? '0', 10);
    const totalPages = Math.ceil(total / limit);

    return {
      data: rows.map(toSafeDelivery),
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasNext: page < totalPages,
        hasPrevious: page > 1,
      },
    };
  }

  /**
   * Find a specific delivery by ID, scoped to a webhook
   */
  async findDeliveryById(
    webhookId: string,
    deliveryId: string
  ): Promise<SafeWebhookDelivery | null> {
    const [delivery] = await this.db
      .select()
      .from(webhookDeliveries)
      .where(and(eq(webhookDeliveries.id, deliveryId), eq(webhookDeliveries.webhookId, webhookId)))
      .limit(1);

    return delivery ? toSafeDelivery(delivery) : null;
  }
}
