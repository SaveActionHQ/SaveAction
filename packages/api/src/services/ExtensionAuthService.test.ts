import type { FastifyInstance } from 'fastify';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SafeExtensionAuthSession } from '../repositories/ExtensionAuthRepository.js';
import type { SafeUser } from '../repositories/UserRepository.js';
import { ExtensionAuthErrors, ExtensionAuthService } from './ExtensionAuthService.js';

describe('ExtensionAuthService', () => {
  let service: ExtensionAuthService;
  let mockFastify: Pick<FastifyInstance, 'jwt'>;
  let mockRepository: {
    create: ReturnType<typeof vi.fn>;
    findBySessionId: ReturnType<typeof vi.fn>;
    updateBySessionId: ReturnType<typeof vi.fn>;
  };
  let mockUserRepository: {
    findById: ReturnType<typeof vi.fn>;
  };

  const mockUser: SafeUser = {
    id: '550e8400-e29b-41d4-a716-446655440100',
    email: 'extension@example.com',
    name: 'Extension User',
    emailVerifiedAt: null,
    failedLoginAttempts: '0',
    lockedUntil: null,
    lastLoginAt: null,
    lastLoginIp: null,
    isActive: true,
    deletedAt: null,
    createdAt: new Date('2024-01-01T00:00:00.000Z'),
    updatedAt: new Date('2024-01-01T00:00:00.000Z'),
  };

  const approvedSession: SafeExtensionAuthSession = {
    id: '550e8400-e29b-41d4-a716-446655440101',
    sessionId: 'sess_abc123',
    source: 'browser-extension',
    verificationCode: 'JOIN-1234',
    status: 'approved',
    approvedByUserId: mockUser.id,
    approvedAt: new Date('2024-01-01T00:00:00.000Z'),
    cancelledAt: null,
    revokedAt: null,
    expiresAt: new Date(Date.now() + 5 * 60 * 1000),
    refreshTokenExpiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    tokenVersion: 1,
    createdAt: new Date('2024-01-01T00:00:00.000Z'),
    updatedAt: new Date('2024-01-01T00:00:00.000Z'),
  };

  beforeEach(() => {
    mockFastify = {
      jwt: {
        sign: vi.fn((payload: { sub: string; type: string }, options?: { expiresIn?: number }) => {
          return `jwt:${payload.sub}:${payload.type}:${options?.expiresIn ?? 'na'}`;
        }),
      },
    } as unknown as Pick<FastifyInstance, 'jwt'>;

    mockRepository = {
      create: vi.fn(),
      findBySessionId: vi.fn(),
      updateBySessionId: vi.fn(),
    };

    mockUserRepository = {
      findById: vi.fn(),
    };

    service = new ExtensionAuthService(
      mockFastify as FastifyInstance,
      mockRepository as never,
      mockUserRepository as never,
      {
        appBaseUrl: 'https://app.saveaction.test',
        refreshTokenSecret: 'test-refresh-secret',
        pollIntervalMs: 1500,
      }
    );
  });

  describe('createSession', () => {
    it('should create a pending browser-extension session', async () => {
      mockRepository.create.mockImplementation(
        async (data: {
          sessionId: string;
          source: string;
          verificationCode: string;
          expiresAt: Date;
        }) => ({
          id: '550e8400-e29b-41d4-a716-446655440200',
          sessionId: data.sessionId,
          source: data.source,
          verificationCode: data.verificationCode,
          status: 'pending',
          approvedByUserId: null,
          approvedAt: null,
          cancelledAt: null,
          revokedAt: null,
          expiresAt: data.expiresAt,
          refreshTokenExpiresAt: null,
          tokenVersion: 0,
          createdAt: new Date(),
          updatedAt: new Date(),
        })
      );

      const result = await service.createSession({ source: 'browser-extension' });

      expect(result.sessionId).toMatch(/^sess_[a-f0-9]{48}$/);
      expect(result.authorizeUrl).toMatch(
        /^https:\/\/app\.saveaction\.test\/connect\/sess_[a-f0-9]{48}$/
      );
      expect(result.verificationCode).toMatch(/^JOIN-\d{4}$/);
      expect(result.pollIntervalMs).toBe(1500);
      expect(mockRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          source: 'browser-extension',
        })
      );
    });
  });

  describe('getSessionStatus', () => {
    it('should keep returning the same refresh token while a session is newly approved', async () => {
      mockRepository.findBySessionId.mockResolvedValue(approvedSession);
      mockUserRepository.findById.mockResolvedValue(mockUser);

      const first = await service.getSessionStatus(approvedSession.sessionId);
      const second = await service.getSessionStatus(approvedSession.sessionId);

      expect(first.status).toBe('approved');
      expect(second.status).toBe('approved');
      expect(first.refreshToken).toBe(second.refreshToken);
      expect(first.account).toEqual({
        id: mockUser.id,
        email: mockUser.email,
        name: mockUser.name,
        avatarUrl: null,
      });
    });

    it('should return expired for a cancelled session', async () => {
      mockRepository.findBySessionId.mockResolvedValue({
        ...approvedSession,
        status: 'cancelled',
        cancelledAt: new Date(),
      });

      const result = await service.getSessionStatus(approvedSession.sessionId);

      expect(result).toEqual({ status: 'expired' });
    });
  });

  describe('refreshTokens', () => {
    it('should rotate the refresh token version', async () => {
      mockRepository.findBySessionId.mockResolvedValue(approvedSession);
      mockRepository.updateBySessionId.mockResolvedValue({
        ...approvedSession,
        tokenVersion: 2,
        updatedAt: new Date(),
      });
      mockUserRepository.findById.mockResolvedValue(mockUser);

      const initial = await service.getSessionStatus(approvedSession.sessionId);
      const refreshed = await service.refreshTokens(initial.refreshToken!);

      expect(refreshed.refreshToken).not.toBe(initial.refreshToken);
      expect(mockRepository.updateBySessionId).toHaveBeenCalledWith(
        approvedSession.sessionId,
        expect.objectContaining({ tokenVersion: 2 })
      );
    });

    it('should reject an invalid refresh token', async () => {
      await expect(service.refreshTokens('invalid-token')).rejects.toBe(
        ExtensionAuthErrors.INVALID_REFRESH_TOKEN
      );
    });
  });
});
