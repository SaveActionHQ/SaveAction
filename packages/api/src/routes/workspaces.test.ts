import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';

const mockWorkspaces = [
  {
    id: 'personal',
    orgId: null,
    type: 'personal',
    name: 'Personal',
    slug: 'personal',
    role: 'owner',
    ownerId: 'user-123',
    plan: null,
    createdAt: null,
    updatedAt: null,
  },
  {
    id: 'org-123',
    orgId: 'org-123',
    type: 'organization',
    name: 'Acme QA',
    slug: 'acme-qa',
    role: 'admin',
    ownerId: 'user-456',
    plan: 'free',
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
  },
] as const;

const createMockOrganizationService = () => ({
  listWorkspaces: vi.fn().mockResolvedValue(mockWorkspaces),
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
  };
});

import workspaceRoutes from './workspaces.js';
import { OrganizationService } from '../services/OrganizationService.js';

describe('Workspace Routes', () => {
  let app: FastifyInstance;
  let mockOrganizationService: ReturnType<typeof createMockOrganizationService>;

  beforeEach(async () => {
    vi.clearAllMocks();
    mockOrganizationService = createMockOrganizationService();

    (OrganizationService as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      () => mockOrganizationService
    );

    app = Fastify();

    app.decorate('authenticate', async function (request: any, reply: any) {
      const mode = request.headers['x-auth-mode'];

      if (mode === 'unauthorized') {
        return reply.status(401).send({
          success: false,
          error: { code: 'UNAUTHORIZED', message: 'Authentication required' },
        });
      }

      request.user = { sub: 'user-123', email: 'test@example.com' };
      request.jwtPayload = request.user;

      if (mode === 'personal-token') {
        request.apiToken = {
          id: 'tok-personal',
          orgId: null,
          scopes: ['projects:read'],
          projectIds: ['*'],
        };
      }

      if (mode === 'org-token') {
        request.apiToken = {
          id: 'tok-org',
          orgId: 'org-123',
          scopes: ['projects:read'],
          projectIds: ['*'],
        };
      }

      if (mode === 'insufficient-scope') {
        request.apiToken = {
          id: 'tok-limited',
          orgId: 'org-123',
          scopes: [],
          projectIds: ['*'],
        };
      }
    });

    await app.register(workspaceRoutes, {
      prefix: '/api/workspaces',
      db: {} as never,
    });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  it('should return personal and organization workspaces for JWT users', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/workspaces',
    });

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.payload);
    expect(body.data).toHaveLength(2);
    expect(body.data[0]).toMatchObject({ type: 'personal', id: 'personal' });
    expect(body.data[1]).toMatchObject({ type: 'organization', id: 'org-123' });
  });

  it('should only return the personal workspace for personal API tokens', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/workspaces',
      headers: {
        'x-auth-mode': 'personal-token',
      },
    });

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.payload);
    expect(body.data).toEqual([expect.objectContaining({ id: 'personal', type: 'personal' })]);
  });

  it('should only return the token organization workspace for organization API tokens', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/workspaces',
      headers: {
        'x-auth-mode': 'org-token',
      },
    });

    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.payload);
    expect(body.data).toEqual([
      expect.objectContaining({ id: 'org-123', orgId: 'org-123', type: 'organization' }),
    ]);
  });

  it('should require projects:read scope for API tokens', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/workspaces',
      headers: {
        'x-auth-mode': 'insufficient-scope',
      },
    });

    expect(response.statusCode).toBe(403);
    expect(JSON.parse(response.payload).error.code).toBe('INSUFFICIENT_SCOPE');
  });
});
