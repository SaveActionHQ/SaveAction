/**
 * Webhooks API Integration Tests
 *
 * Tests CRUD, delivery log, pause/resume, test delivery, and redeliver endpoints
 * with a real PostgreSQL database. fetch() is mocked to prevent actual HTTP calls.
 */

import { describe, it, expect, beforeAll, afterAll, vi, beforeEach } from 'vitest';
import {
  createTestApp,
  createUser,
  type TestApp,
} from './helpers/index.js';

// Mock fetch globally — webhooks must not make real HTTP calls in tests
vi.stubGlobal('fetch', vi.fn());

const mockFetchSuccess = () => {
  (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
    status: 200,
    text: vi.fn().mockResolvedValue('{"ok":true}'),
    headers: { forEach: vi.fn() },
  });
};

describe('Webhooks Routes Integration', () => {
  let testApp: TestApp;

  beforeAll(async () => {
    testApp = await createTestApp();
  });

  afterAll(async () => {
    await testApp.close();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockFetchSuccess();
  });

  // ─── Helper ────────────────────────────────────────────────────────────────

  async function getAuthToken(email: string, password: string): Promise<string> {
    const response = await testApp.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { 'Content-Type': 'application/json' },
      payload: { email, password },
    });
    const body = JSON.parse(response.payload);
    return body.data.tokens.accessToken;
  }

  async function createWebhook(token: string, overrides: Record<string, unknown> = {}) {
    const response = await testApp.app.inject({
      method: 'POST',
      url: '/api/v1/webhooks',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      payload: {
        name: 'Test Webhook',
        url: 'https://example.com/hook',
        events: ['run.passed', 'run.failed'],
        ...overrides,
      },
    });
    return response;
  }

  // ─── POST /webhooks ────────────────────────────────────────────────────────

  describe('POST /api/v1/webhooks', () => {
    it('should create a webhook and return 201', async () => {
      const user = await createUser({ email: 'wh-create@example.com' });
      const token = await getAuthToken(user.email, user.plainPassword);

      const response = await createWebhook(token);

      expect(response.statusCode).toBe(201);
      const body = JSON.parse(response.payload);
      expect(body.success).toBe(true);
      expect(body.data.id).toBeDefined();
      expect(body.data.name).toBe('Test Webhook');
      expect(body.data.url).toBe('https://example.com/hook');
      expect(body.data.status).toBe('active');
      expect(typeof body.data.secret).toBe('string');
      expect(body.data.secret.length).toBe(64); // auto-generated 32-byte hex
    });

    it('should create a webhook with explicit secret', async () => {
      const user = await createUser({ email: 'wh-create-secret@example.com' });
      const token = await getAuthToken(user.email, user.plainPassword);

      const response = await createWebhook(token, { secret: 'my-explicit-secret-12345678' });

      expect(response.statusCode).toBe(201);
      const body = JSON.parse(response.payload);
      expect(body.data.secret).toBe('my-explicit-secret-12345678');
    });

    it('should return 401 without authentication', async () => {
      const response = await testApp.app.inject({
        method: 'POST',
        url: '/api/v1/webhooks',
        headers: { 'Content-Type': 'application/json' },
        payload: { name: 'W', url: 'https://example.com/hook' },
      });
      expect(response.statusCode).toBe(401);
    });

    it('should return 400 for invalid event type', async () => {
      const user = await createUser({ email: 'wh-invalid-event@example.com' });
      const token = await getAuthToken(user.email, user.plainPassword);

      const response = await createWebhook(token, { events: ['not.a.real.event'] });
      expect(response.statusCode).toBe(400);
    });

    it('should return 400 for missing name', async () => {
      const user = await createUser({ email: 'wh-no-name@example.com' });
      const token = await getAuthToken(user.email, user.plainPassword);

      const response = await testApp.app.inject({
        method: 'POST',
        url: '/api/v1/webhooks',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        payload: { url: 'https://example.com/hook' },
      });
      expect(response.statusCode).toBe(400);
    });
  });

  // ─── GET /webhooks ─────────────────────────────────────────────────────────

  describe('GET /api/v1/webhooks', () => {
    it('should list webhooks for authenticated user', async () => {
      const user = await createUser({ email: 'wh-list@example.com' });
      const token = await getAuthToken(user.email, user.plainPassword);

      // Create two webhooks
      await createWebhook(token);
      await createWebhook(token, { name: 'Second Webhook' });

      const response = await testApp.app.inject({
        method: 'GET',
        url: '/api/v1/webhooks',
        headers: { Authorization: `Bearer ${token}` },
      });

      expect(response.statusCode).toBe(200);
      const body = JSON.parse(response.payload);
      expect(body.success).toBe(true);
      expect(Array.isArray(body.data)).toBe(true);
      expect(body.data.length).toBeGreaterThanOrEqual(2);
      expect(body.pagination).toBeDefined();
    });

    it('should not return other users webhooks', async () => {
      const user1 = await createUser({ email: 'wh-isolation-1@example.com' });
      const user2 = await createUser({ email: 'wh-isolation-2@example.com' });
      const token1 = await getAuthToken(user1.email, user1.plainPassword);
      const token2 = await getAuthToken(user2.email, user2.plainPassword);

      await createWebhook(token1, { name: 'User1 webhook' });

      const response = await testApp.app.inject({
        method: 'GET',
        url: '/api/v1/webhooks',
        headers: { Authorization: `Bearer ${token2}` },
      });

      expect(response.statusCode).toBe(200);
      const body = JSON.parse(response.payload);
      const user1Webhooks = body.data.filter((w: { name: string }) => w.name === 'User1 webhook');
      expect(user1Webhooks.length).toBe(0);
    });

    it('should return 401 without authentication', async () => {
      const response = await testApp.app.inject({ method: 'GET', url: '/api/v1/webhooks' });
      expect(response.statusCode).toBe(401);
    });
  });

  // ─── GET /webhooks/:id ─────────────────────────────────────────────────────

  describe('GET /api/v1/webhooks/:id', () => {
    it('should return webhook by ID', async () => {
      const user = await createUser({ email: 'wh-getbyid@example.com' });
      const token = await getAuthToken(user.email, user.plainPassword);

      const createRes = await createWebhook(token);
      const webhookId = JSON.parse(createRes.payload).data.id;

      const response = await testApp.app.inject({
        method: 'GET',
        url: `/api/v1/webhooks/${webhookId}`,
        headers: { Authorization: `Bearer ${token}` },
      });

      expect(response.statusCode).toBe(200);
      const body = JSON.parse(response.payload);
      expect(body.data.id).toBe(webhookId);
    });

    it('should return 404 for non-existent webhook', async () => {
      const user = await createUser({ email: 'wh-notfound@example.com' });
      const token = await getAuthToken(user.email, user.plainPassword);

      const response = await testApp.app.inject({
        method: 'GET',
        url: '/api/v1/webhooks/00000000-0000-0000-0000-000000000000',
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(response.statusCode).toBe(404);
    });

    it('should return 403 for webhook owned by another user', async () => {
      const user1 = await createUser({ email: 'wh-403-owner@example.com' });
      const user2 = await createUser({ email: 'wh-403-other@example.com' });
      const token1 = await getAuthToken(user1.email, user1.plainPassword);
      const token2 = await getAuthToken(user2.email, user2.plainPassword);

      const createRes = await createWebhook(token1);
      const webhookId = JSON.parse(createRes.payload).data.id;

      const response = await testApp.app.inject({
        method: 'GET',
        url: `/api/v1/webhooks/${webhookId}`,
        headers: { Authorization: `Bearer ${token2}` },
      });
      expect(response.statusCode).toBe(403);
    });
  });

  // ─── PATCH /webhooks/:id ───────────────────────────────────────────────────

  describe('PATCH /api/v1/webhooks/:id', () => {
    it('should update webhook name', async () => {
      const user = await createUser({ email: 'wh-update@example.com' });
      const token = await getAuthToken(user.email, user.plainPassword);

      const createRes = await createWebhook(token);
      const webhookId = JSON.parse(createRes.payload).data.id;

      const response = await testApp.app.inject({
        method: 'PATCH',
        url: `/api/v1/webhooks/${webhookId}`,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        payload: { name: 'Renamed Webhook' },
      });

      expect(response.statusCode).toBe(200);
      const body = JSON.parse(response.payload);
      expect(body.data.name).toBe('Renamed Webhook');
    });

    it('should pause a webhook', async () => {
      const user = await createUser({ email: 'wh-pause@example.com' });
      const token = await getAuthToken(user.email, user.plainPassword);

      const createRes = await createWebhook(token);
      const webhookId = JSON.parse(createRes.payload).data.id;

      const response = await testApp.app.inject({
        method: 'PATCH',
        url: `/api/v1/webhooks/${webhookId}`,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        payload: { status: 'paused' },
      });

      expect(response.statusCode).toBe(200);
      const body = JSON.parse(response.payload);
      expect(body.data.status).toBe('paused');
    });

    it('should resume a paused webhook', async () => {
      const user = await createUser({ email: 'wh-resume@example.com' });
      const token = await getAuthToken(user.email, user.plainPassword);

      const createRes = await createWebhook(token);
      const webhookId = JSON.parse(createRes.payload).data.id;

      // Pause first
      await testApp.app.inject({
        method: 'PATCH',
        url: `/api/v1/webhooks/${webhookId}`,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        payload: { status: 'paused' },
      });

      // Resume
      const response = await testApp.app.inject({
        method: 'PATCH',
        url: `/api/v1/webhooks/${webhookId}`,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        payload: { status: 'active' },
      });

      expect(response.statusCode).toBe(200);
      const body = JSON.parse(response.payload);
      expect(body.data.status).toBe('active');
    });
  });

  // ─── DELETE /webhooks/:id ──────────────────────────────────────────────────

  describe('DELETE /api/v1/webhooks/:id', () => {
    it('should soft delete a webhook', async () => {
      const user = await createUser({ email: 'wh-delete@example.com' });
      const token = await getAuthToken(user.email, user.plainPassword);

      const createRes = await createWebhook(token);
      const webhookId = JSON.parse(createRes.payload).data.id;

      const deleteResponse = await testApp.app.inject({
        method: 'DELETE',
        url: `/api/v1/webhooks/${webhookId}`,
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(deleteResponse.statusCode).toBe(200);

      // Confirm it no longer appears in list
      const listResponse = await testApp.app.inject({
        method: 'GET',
        url: '/api/v1/webhooks',
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = JSON.parse(listResponse.payload);
      const found = body.data.find((w: { id: string }) => w.id === webhookId);
      expect(found).toBeUndefined();
    });

    it('should return 404 when deleting non-existent webhook', async () => {
      const user = await createUser({ email: 'wh-del-404@example.com' });
      const token = await getAuthToken(user.email, user.plainPassword);

      const response = await testApp.app.inject({
        method: 'DELETE',
        url: '/api/v1/webhooks/00000000-0000-0000-0000-000000000000',
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(response.statusCode).toBe(404);
    });
  });

  // ─── POST /webhooks/:id/test ───────────────────────────────────────────────

  describe('POST /api/v1/webhooks/:id/test', () => {
    it('should create a delivery record and return it', async () => {
      const user = await createUser({ email: 'wh-test-delivery@example.com' });
      const token = await getAuthToken(user.email, user.plainPassword);

      const createRes = await createWebhook(token);
      const webhookId = JSON.parse(createRes.payload).data.id;

      const response = await testApp.app.inject({
        method: 'POST',
        url: `/api/v1/webhooks/${webhookId}/test`,
        headers: { Authorization: `Bearer ${token}` },
      });

      expect(response.statusCode).toBe(200);
      const body = JSON.parse(response.payload);
      expect(body.success).toBe(true);
      expect(body.data.id).toBeDefined();
      expect(body.data.eventType).toBe('ping');
      expect(body.data.webhookId).toBe(webhookId);
    });

    it('should record failed delivery on non-2xx response', async () => {
      (global.fetch as ReturnType<typeof vi.fn>).mockResolvedValue({
        status: 500,
        text: vi.fn().mockResolvedValue('Internal Server Error'),
        headers: { forEach: vi.fn() },
      });

      const user = await createUser({ email: 'wh-test-fail@example.com' });
      const token = await getAuthToken(user.email, user.plainPassword);

      const createRes = await createWebhook(token);
      const webhookId = JSON.parse(createRes.payload).data.id;

      const response = await testApp.app.inject({
        method: 'POST',
        url: `/api/v1/webhooks/${webhookId}/test`,
        headers: { Authorization: `Bearer ${token}` },
      });

      expect(response.statusCode).toBe(200);
      const body = JSON.parse(response.payload);
      expect(body.data.success).toBe(false);
      expect(body.data.responseCode).toBe('500');
    });
  });

  // ─── GET /webhooks/:id/deliveries ──────────────────────────────────────────

  describe('GET /api/v1/webhooks/:id/deliveries', () => {
    it('should return empty delivery list initially', async () => {
      const user = await createUser({ email: 'wh-deliveries-empty@example.com' });
      const token = await getAuthToken(user.email, user.plainPassword);

      const createRes = await createWebhook(token);
      const webhookId = JSON.parse(createRes.payload).data.id;

      const response = await testApp.app.inject({
        method: 'GET',
        url: `/api/v1/webhooks/${webhookId}/deliveries`,
        headers: { Authorization: `Bearer ${token}` },
      });

      expect(response.statusCode).toBe(200);
      const body = JSON.parse(response.payload);
      expect(body.success).toBe(true);
      expect(Array.isArray(body.data)).toBe(true);
      expect(body.pagination.total).toBe(0);
    });

    it('should list delivery records after test delivery', async () => {
      const user = await createUser({ email: 'wh-deliveries-list@example.com' });
      const token = await getAuthToken(user.email, user.plainPassword);

      const createRes = await createWebhook(token);
      const webhookId = JSON.parse(createRes.payload).data.id;

      // Send test delivery
      await testApp.app.inject({
        method: 'POST',
        url: `/api/v1/webhooks/${webhookId}/test`,
        headers: { Authorization: `Bearer ${token}` },
      });

      const response = await testApp.app.inject({
        method: 'GET',
        url: `/api/v1/webhooks/${webhookId}/deliveries`,
        headers: { Authorization: `Bearer ${token}` },
      });

      expect(response.statusCode).toBe(200);
      const body = JSON.parse(response.payload);
      expect(body.pagination.total).toBe(1);
      expect(body.data[0].eventType).toBe('ping');
    });
  });

  // ─── POST /webhooks/:id/deliveries/:deliveryId/redeliver ──────────────────

  describe('POST /api/v1/webhooks/:id/deliveries/:deliveryId/redeliver', () => {
    it('should create a new delivery with incremented attempt number', async () => {
      const user = await createUser({ email: 'wh-redeliver@example.com' });
      const token = await getAuthToken(user.email, user.plainPassword);

      const createRes = await createWebhook(token);
      const webhookId = JSON.parse(createRes.payload).data.id;

      // Send test delivery to create a delivery record
      const testRes = await testApp.app.inject({
        method: 'POST',
        url: `/api/v1/webhooks/${webhookId}/test`,
        headers: { Authorization: `Bearer ${token}` },
      });
      const deliveryId = JSON.parse(testRes.payload).data.id;

      // Redeliver
      const response = await testApp.app.inject({
        method: 'POST',
        url: `/api/v1/webhooks/${webhookId}/deliveries/${deliveryId}/redeliver`,
        headers: { Authorization: `Bearer ${token}` },
      });

      expect(response.statusCode).toBe(200);
      const body = JSON.parse(response.payload);
      expect(body.success).toBe(true);
      expect(body.data.attemptNumber).toBe(2); // original was 1, redeliver = 2
      expect(body.data.webhookId).toBe(webhookId);
    });

    it('should return 404 for non-existent delivery', async () => {
      const user = await createUser({ email: 'wh-redeliver-404@example.com' });
      const token = await getAuthToken(user.email, user.plainPassword);

      const createRes = await createWebhook(token);
      const webhookId = JSON.parse(createRes.payload).data.id;

      const response = await testApp.app.inject({
        method: 'POST',
        url: `/api/v1/webhooks/${webhookId}/deliveries/00000000-0000-0000-0000-000000000000/redeliver`,
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(response.statusCode).toBe(404);
    });
  });
});
