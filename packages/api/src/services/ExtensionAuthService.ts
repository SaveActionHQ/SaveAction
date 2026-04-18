import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AccessTokenPayload } from '../auth/types.js';
import {
  ExtensionAuthRepository,
  type SafeExtensionAuthSession,
} from '../repositories/ExtensionAuthRepository.js';
import { UserRepository, type SafeUser } from '../repositories/UserRepository.js';

const extensionAuthSourceSchema = z.object({
  source: z.literal('browser-extension'),
});

const EXTENSION_REFRESH_TOKEN_PREFIX = 'sa_ext_rt_';

export interface ExtensionAuthAccount {
  id: string;
  email: string;
  name: string | null;
  avatarUrl: string | null;
}

export interface ExtensionAuthSessionPreview {
  sessionId: string;
  source: string;
  verificationCode: string;
  status: 'pending' | 'approved' | 'expired' | 'cancelled';
  expiresAt: string;
  approvedAt: string | null;
}

export interface ExtensionAuthSessionStatusResponse {
  status: 'pending' | 'approved' | 'expired';
  accessToken?: string;
  refreshToken?: string;
  accessTokenExpiresAt?: string;
  account?: ExtensionAuthAccount;
}

export interface ExtensionAuthTokenResponse {
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresAt: string;
  account: ExtensionAuthAccount;
}

export interface ExtensionAuthServiceConfig {
  appBaseUrl: string;
  accessTokenExpiry: string;
  refreshTokenExpiry: string;
  sessionExpiry: string;
  approvedSessionExpiry: string;
  pollIntervalMs: number;
  refreshTokenSecret: string;
}

const DEFAULT_CONFIG: ExtensionAuthServiceConfig = {
  appBaseUrl: 'http://localhost:3000',
  accessTokenExpiry: '15m',
  refreshTokenExpiry: '30d',
  sessionExpiry: '15m',
  approvedSessionExpiry: '10m',
  pollIntervalMs: 2000,
  refreshTokenSecret: 'change-me',
};

export class ExtensionAuthError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly statusCode: number
  ) {
    super(message);
    this.name = 'ExtensionAuthError';
  }
}

export const ExtensionAuthErrors = {
  SESSION_NOT_FOUND: new ExtensionAuthError(
    'Extension auth session not found',
    'EXTENSION_AUTH_SESSION_NOT_FOUND',
    404
  ),
  SESSION_EXPIRED: new ExtensionAuthError(
    'Extension auth session has expired',
    'EXTENSION_AUTH_SESSION_EXPIRED',
    410
  ),
  SESSION_ALREADY_APPROVED: new ExtensionAuthError(
    'Extension auth session is already approved',
    'EXTENSION_AUTH_SESSION_ALREADY_APPROVED',
    409
  ),
  SESSION_CANCELLED: new ExtensionAuthError(
    'Extension auth session was cancelled',
    'EXTENSION_AUTH_SESSION_CANCELLED',
    410
  ),
  INVALID_REFRESH_TOKEN: new ExtensionAuthError(
    'Invalid extension refresh token',
    'EXTENSION_AUTH_INVALID_REFRESH_TOKEN',
    401
  ),
  USER_NOT_FOUND: new ExtensionAuthError(
    'Authenticated user could not be loaded',
    'EXTENSION_AUTH_USER_NOT_FOUND',
    404
  ),
} as const;

function parseDuration(duration: string): number {
  const match = duration.match(/^(\d+)([smhd])$/);
  if (!match) {
    throw new Error(`Invalid duration format: ${duration}`);
  }

  const value = Number.parseInt(match[1], 10);
  const unit = match[2];

  switch (unit) {
    case 's':
      return value;
    case 'm':
      return value * 60;
    case 'h':
      return value * 3600;
    case 'd':
      return value * 86400;
    default:
      throw new Error(`Invalid duration unit: ${unit}`);
  }
}

function toAccount(user: SafeUser): ExtensionAuthAccount {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    avatarUrl: null,
  };
}

export class ExtensionAuthService {
  private readonly config: ExtensionAuthServiceConfig;
  private readonly accessTokenExpirySeconds: number;
  private readonly refreshTokenExpirySeconds: number;
  private readonly sessionExpirySeconds: number;
  private readonly approvedSessionExpirySeconds: number;

  constructor(
    private readonly fastify: FastifyInstance,
    private readonly repository: ExtensionAuthRepository,
    private readonly userRepository: UserRepository,
    config?: Partial<ExtensionAuthServiceConfig>
  ) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.accessTokenExpirySeconds = parseDuration(this.config.accessTokenExpiry);
    this.refreshTokenExpirySeconds = parseDuration(this.config.refreshTokenExpiry);
    this.sessionExpirySeconds = parseDuration(this.config.sessionExpiry);
    this.approvedSessionExpirySeconds = parseDuration(this.config.approvedSessionExpiry);
  }

  async createSession(request: unknown): Promise<{
    sessionId: string;
    authorizeUrl: string;
    verificationCode: string;
    expiresAt: string;
    pollIntervalMs: number;
  }> {
    const validated = extensionAuthSourceSchema.parse(request);
    const sessionId = this.generateSessionId();
    const verificationCode = this.generateVerificationCode();
    const expiresAt = this.addSeconds(this.sessionExpirySeconds);

    const session = await this.repository.create({
      sessionId,
      source: validated.source,
      verificationCode,
      expiresAt,
    });

    return {
      sessionId: session.sessionId,
      authorizeUrl: `${this.normalizeBaseUrl(this.config.appBaseUrl)}/connect/${session.sessionId}`,
      verificationCode: session.verificationCode,
      expiresAt: session.expiresAt.toISOString(),
      pollIntervalMs: this.config.pollIntervalMs,
    };
  }

  async getSessionStatus(sessionId: string): Promise<ExtensionAuthSessionStatusResponse> {
    const session = await this.repository.findBySessionId(sessionId);

    if (!session) {
      throw ExtensionAuthErrors.SESSION_NOT_FOUND;
    }

    const pollStatus = this.resolvePollStatus(session);
    if (pollStatus !== 'approved') {
      return { status: pollStatus };
    }

    const user = await this.getApprovedUser(session);
    const tokens = this.issueTokens(user, session.sessionId, session.tokenVersion);

    return {
      status: 'approved',
      ...tokens,
    };
  }

  async getSessionPreview(sessionId: string): Promise<ExtensionAuthSessionPreview> {
    const session = await this.repository.findBySessionId(sessionId);

    if (!session) {
      throw ExtensionAuthErrors.SESSION_NOT_FOUND;
    }

    return this.toPreview(session, this.resolvePreviewStatus(session));
  }

  async approveSession(sessionId: string, userId: string): Promise<ExtensionAuthSessionPreview> {
    const session = await this.repository.findBySessionId(sessionId);

    if (!session) {
      throw ExtensionAuthErrors.SESSION_NOT_FOUND;
    }

    const previewStatus = this.resolvePreviewStatus(session);
    if (previewStatus === 'expired') {
      throw ExtensionAuthErrors.SESSION_EXPIRED;
    }

    if (previewStatus === 'cancelled') {
      throw ExtensionAuthErrors.SESSION_CANCELLED;
    }

    if (session.status === 'approved') {
      return this.toPreview(session, 'approved');
    }

    const user = await this.userRepository.findById(userId);
    if (!user) {
      throw ExtensionAuthErrors.USER_NOT_FOUND;
    }

    const now = new Date();
    const approved = await this.repository.updateBySessionId(sessionId, {
      status: 'approved',
      approvedByUserId: user.id,
      approvedAt: now,
      expiresAt: this.addSeconds(this.approvedSessionExpirySeconds),
      refreshTokenExpiresAt: this.addSeconds(this.refreshTokenExpirySeconds),
      tokenVersion: 1,
      cancelledAt: null,
      revokedAt: null,
    });

    if (!approved) {
      throw ExtensionAuthErrors.SESSION_NOT_FOUND;
    }

    return this.toPreview(approved, 'approved');
  }

  async cancelSession(sessionId: string): Promise<ExtensionAuthSessionPreview> {
    const session = await this.repository.findBySessionId(sessionId);

    if (!session) {
      throw ExtensionAuthErrors.SESSION_NOT_FOUND;
    }

    const previewStatus = this.resolvePreviewStatus(session);
    if (previewStatus === 'expired') {
      throw ExtensionAuthErrors.SESSION_EXPIRED;
    }

    if (session.status === 'approved') {
      throw ExtensionAuthErrors.SESSION_ALREADY_APPROVED;
    }

    if (session.status === 'cancelled') {
      return this.toPreview(session, 'cancelled');
    }

    const cancelled = await this.repository.updateBySessionId(sessionId, {
      status: 'cancelled',
      cancelledAt: new Date(),
      expiresAt: new Date(),
    });

    if (!cancelled) {
      throw ExtensionAuthErrors.SESSION_NOT_FOUND;
    }

    return this.toPreview(cancelled, 'cancelled');
  }

  async refreshTokens(refreshToken: string): Promise<ExtensionAuthTokenResponse> {
    const parsedToken = this.parseRefreshToken(refreshToken);
    if (!parsedToken) {
      throw ExtensionAuthErrors.INVALID_REFRESH_TOKEN;
    }

    const session = await this.repository.findBySessionId(parsedToken.sessionId);
    if (!this.canUseRefreshToken(session, parsedToken.tokenVersion)) {
      throw ExtensionAuthErrors.INVALID_REFRESH_TOKEN;
    }

    const user = await this.getApprovedUser(session);
    const nextTokenVersion = session.tokenVersion + 1;
    const refreshed = await this.repository.updateBySessionId(session.sessionId, {
      tokenVersion: nextTokenVersion,
      refreshTokenExpiresAt: this.addSeconds(this.refreshTokenExpirySeconds),
    });

    if (!refreshed) {
      throw ExtensionAuthErrors.INVALID_REFRESH_TOKEN;
    }

    return this.issueTokens(user, refreshed.sessionId, nextTokenVersion);
  }

  async logout(userId: string, refreshToken?: string): Promise<void> {
    if (!refreshToken) {
      return;
    }

    const parsedToken = this.parseRefreshToken(refreshToken);
    if (!parsedToken) {
      return;
    }

    const session = await this.repository.findBySessionId(parsedToken.sessionId);
    if (!session || session.approvedByUserId !== userId) {
      return;
    }

    await this.repository.updateBySessionId(session.sessionId, {
      revokedAt: new Date(),
      refreshTokenExpiresAt: new Date(),
      expiresAt: new Date(),
      tokenVersion: session.tokenVersion + 1,
    });
  }

  private async getApprovedUser(session: SafeExtensionAuthSession): Promise<SafeUser> {
    if (!session.approvedByUserId || session.status !== 'approved') {
      throw ExtensionAuthErrors.INVALID_REFRESH_TOKEN;
    }

    const user = await this.userRepository.findById(session.approvedByUserId);
    if (!user || !user.isActive) {
      throw ExtensionAuthErrors.INVALID_REFRESH_TOKEN;
    }

    return user;
  }

  private issueTokens(
    user: SafeUser,
    sessionId: string,
    tokenVersion: number
  ): ExtensionAuthTokenResponse {
    const accessTokenExpiresAt = this.addSeconds(this.accessTokenExpirySeconds);
    const accessPayload: AccessTokenPayload = {
      sub: user.id,
      email: user.email,
      name: user.name ?? undefined,
      type: 'access',
    };

    const accessToken = this.fastify.jwt.sign(accessPayload, {
      expiresIn: this.accessTokenExpirySeconds,
    });

    return {
      accessToken,
      refreshToken: this.buildRefreshToken(sessionId, tokenVersion),
      accessTokenExpiresAt: accessTokenExpiresAt.toISOString(),
      account: toAccount(user),
    };
  }

  private resolvePollStatus(
    session: SafeExtensionAuthSession
  ): ExtensionAuthSessionStatusResponse['status'] {
    const now = Date.now();

    if (session.revokedAt) {
      return 'expired';
    }

    if (session.status === 'cancelled') {
      return 'expired';
    }

    if (session.status === 'pending') {
      return session.expiresAt.getTime() > now ? 'pending' : 'expired';
    }

    return session.expiresAt.getTime() > now ? 'approved' : 'expired';
  }

  private resolvePreviewStatus(
    session: SafeExtensionAuthSession
  ): ExtensionAuthSessionPreview['status'] {
    if (session.revokedAt) {
      return 'expired';
    }

    if (session.status === 'cancelled') {
      return 'cancelled';
    }

    if (session.status === 'pending' && session.expiresAt.getTime() <= Date.now()) {
      return 'expired';
    }

    return session.status;
  }

  private toPreview(
    session: SafeExtensionAuthSession,
    status: ExtensionAuthSessionPreview['status']
  ): ExtensionAuthSessionPreview {
    return {
      sessionId: session.sessionId,
      source: session.source,
      verificationCode: session.verificationCode,
      status,
      expiresAt: session.expiresAt.toISOString(),
      approvedAt: session.approvedAt?.toISOString() ?? null,
    };
  }

  private canUseRefreshToken(
    session: SafeExtensionAuthSession | null,
    tokenVersion: number
  ): session is SafeExtensionAuthSession {
    return Boolean(
      session &&
        session.status === 'approved' &&
        !session.revokedAt &&
        session.approvedByUserId &&
        session.refreshTokenExpiresAt &&
        session.refreshTokenExpiresAt.getTime() > Date.now() &&
        session.tokenVersion === tokenVersion
    );
  }

  private buildRefreshToken(sessionId: string, tokenVersion: number): string {
    const message = `${sessionId}.${tokenVersion}`;
    const signature = createHmac('sha256', this.config.refreshTokenSecret)
      .update(message)
      .digest('base64url');

    return `${EXTENSION_REFRESH_TOKEN_PREFIX}${sessionId}.${tokenVersion}.${signature}`;
  }

  private parseRefreshToken(token: string): { sessionId: string; tokenVersion: number } | null {
    if (!token.startsWith(EXTENSION_REFRESH_TOKEN_PREFIX)) {
      return null;
    }

    const [sessionId, tokenVersionRaw, signature] = token
      .slice(EXTENSION_REFRESH_TOKEN_PREFIX.length)
      .split('.');

    const tokenVersion = Number.parseInt(tokenVersionRaw ?? '', 10);
    if (!sessionId || !Number.isInteger(tokenVersion) || tokenVersion < 1 || !signature) {
      return null;
    }

    const expectedSignature = createHmac('sha256', this.config.refreshTokenSecret)
      .update(`${sessionId}.${tokenVersion}`)
      .digest('base64url');

    const actual = Buffer.from(signature);
    const expected = Buffer.from(expectedSignature);
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
      return null;
    }

    return { sessionId, tokenVersion };
  }

  private generateSessionId(): string {
    return `sess_${randomBytes(24).toString('hex')}`;
  }

  private generateVerificationCode(): string {
    return `JOIN-${randomInt(1000, 10000)}`;
  }

  private addSeconds(seconds: number): Date {
    return new Date(Date.now() + seconds * 1000);
  }

  private normalizeBaseUrl(baseUrl: string): string {
    return baseUrl.endsWith('/') ? baseUrl.slice(0, -1) : baseUrl;
  }
}
