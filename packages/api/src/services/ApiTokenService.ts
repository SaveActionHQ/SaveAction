/**
 * API Token Service
 *
 * Business logic for API token management.
 * Handles token generation, validation, listing, and revocation.
 */

import { createHash, randomBytes } from 'crypto';
import type {
  ApiTokenRepository,
  SafeApiToken,
  ApiTokenWithHash,
} from '../repositories/ApiTokenRepository.js';
import type { OrganizationRepository } from '../repositories/OrganizationRepository.js';
import type { ProjectRepository } from '../repositories/ProjectRepository.js';
import {
  PROJECT_ACCESS_ALL,
  TOKEN_PREFIX_LIVE,
  type ApiTokenScope,
  type ApiTokenResponse,
  type ApiTokenCreateResponse,
  type ApiTokenListResponse,
  type ValidatedApiToken,
  type CreateTokenRequest,
} from '../auth/api-token-types.js';

/**
 * API Token Service Error
 */
export class ApiTokenError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly statusCode: number = 400
  ) {
    super(message);
    this.name = 'ApiTokenError';
  }
}

/**
 * Predefined API token errors
 */
export const ApiTokenErrors = {
  TOKEN_NOT_FOUND: new ApiTokenError('API token not found', 'TOKEN_NOT_FOUND', 404),
  TOKEN_INVALID: new ApiTokenError('Invalid API token', 'TOKEN_INVALID', 401),
  TOKEN_EXPIRED: new ApiTokenError('API token has expired', 'TOKEN_EXPIRED', 401),
  TOKEN_REVOKED: new ApiTokenError('API token has been revoked', 'TOKEN_REVOKED', 401),
  TOKEN_LIMIT_REACHED: new ApiTokenError(
    'Maximum number of active tokens reached',
    'TOKEN_LIMIT_REACHED',
    400
  ),
  ORG_ADMIN_REQUIRED: new ApiTokenError(
    'Organization admin or owner access is required to manage organization tokens',
    'ORG_ADMIN_REQUIRED',
    403
  ),
  INSUFFICIENT_SCOPE: new ApiTokenError('Insufficient token scope', 'INSUFFICIENT_SCOPE', 403),
  NOT_AUTHORIZED: new ApiTokenError('Not authorized to manage this token', 'NOT_AUTHORIZED', 403),
  INVALID_PROJECT_SELECTION: new ApiTokenError(
    'One or more selected projects are outside the allowed token scope',
    'INVALID_PROJECT_SELECTION',
    400
  ),
} as const;

/**
 * Service configuration
 */
export interface ApiTokenServiceConfig {
  /** Maximum active tokens per user (default: 10) */
  maxTokensPerUser: number;
  /** Token random bytes length (default: 32) */
  tokenLength: number;
}

export interface ApiTokenServiceOptions extends Partial<ApiTokenServiceConfig> {
  organizationRepository?: OrganizationRepository;
  projectRepository?: ProjectRepository;
}

/**
 * Default configuration
 */
const DEFAULT_CONFIG: ApiTokenServiceConfig = {
  maxTokensPerUser: 10,
  tokenLength: 32,
};

/**
 * Convert SafeApiToken to ApiTokenResponse
 */
function toResponse(token: SafeApiToken): ApiTokenResponse {
  return {
    id: token.id,
    orgId: token.orgId,
    name: token.name,
    tokenPrefix: token.tokenPrefix,
    tokenSuffix: token.tokenSuffix,
    scopes: token.scopes as ApiTokenScope[],
    projectIds: token.projectIds,
    lastUsedAt: token.lastUsedAt,
    useCount: token.useCount,
    expiresAt: token.expiresAt,
    revokedAt: token.revokedAt,
    createdAt: token.createdAt,
  };
}

/**
 * API Token Service class
 */
export class ApiTokenService {
  private readonly config: ApiTokenServiceConfig;
  private readonly organizationRepository?: OrganizationRepository;
  private readonly projectRepository?: ProjectRepository;

  constructor(
    private readonly tokenRepository: ApiTokenRepository,
    options?: ApiTokenServiceOptions
  ) {
    this.config = {
      maxTokensPerUser: options?.maxTokensPerUser ?? DEFAULT_CONFIG.maxTokensPerUser,
      tokenLength: options?.tokenLength ?? DEFAULT_CONFIG.tokenLength,
    };
    this.organizationRepository = options?.organizationRepository;
    this.projectRepository = options?.projectRepository;
  }

  private async requireOrgAdmin(userId: string, orgId: string): Promise<void> {
    if (!this.organizationRepository) {
      throw new Error(
        'ApiTokenService requires an OrganizationRepository for org token management'
      );
    }

    const membership = await this.organizationRepository.findByIdForUser(userId, orgId);
    if (!membership || (membership.role !== 'owner' && membership.role !== 'admin')) {
      throw ApiTokenErrors.ORG_ADMIN_REQUIRED;
    }
  }

  private async validateRequestedProjectIds(
    userId: string,
    projectIds: string[],
    orgId: string | null
  ): Promise<void> {
    if (projectIds.includes(PROJECT_ACCESS_ALL)) {
      return;
    }

    if (!this.projectRepository) {
      return;
    }

    const projectRepository = this.projectRepository;
    const allowedProjectIds = orgId
      ? await projectRepository.listProjectIdsByOrg(orgId)
      : await projectRepository.listPersonalProjectIds(userId);
    const invalidProjectIds = projectIds.filter(
      (projectId) => !allowedProjectIds.includes(projectId)
    );

    if (invalidProjectIds.length > 0) {
      throw ApiTokenErrors.INVALID_PROJECT_SELECTION;
    }
  }

  private async resolveAuthorizedProjectIds(token: ApiTokenWithHash): Promise<string[]> {
    if (!token.projectIds.includes(PROJECT_ACCESS_ALL)) {
      return token.projectIds;
    }

    if (!this.projectRepository) {
      return token.projectIds;
    }

    const projectRepository = this.projectRepository;

    return token.orgId
      ? projectRepository.listProjectIdsByOrg(token.orgId)
      : projectRepository.listPersonalProjectIds(token.userId);
  }

  /**
   * Generate a new personal API token
   *
   * Token format: sa_live_<32 random hex chars>
   * Total length: 8 (prefix) + 64 (hex) = 72 characters
   */
  async createToken(userId: string, data: CreateTokenRequest): Promise<ApiTokenCreateResponse> {
    const projectIds = data.projectIds ?? [PROJECT_ACCESS_ALL];

    // Check token limit
    const activeCount = await this.tokenRepository.countActiveByUserId(userId);
    if (activeCount >= this.config.maxTokensPerUser) {
      throw ApiTokenErrors.TOKEN_LIMIT_REACHED;
    }

    await this.validateRequestedProjectIds(userId, projectIds, null);

    // Generate random token
    const randomPart = randomBytes(this.config.tokenLength).toString('hex');
    const fullToken = `${TOKEN_PREFIX_LIVE}${randomPart}`;

    // Hash for storage (SHA-256)
    const tokenHash = this.hashToken(fullToken);

    // Extract suffix for display (last 4 chars of random part)
    const tokenSuffix = randomPart.slice(-4);

    // Create token in database
    const token = await this.tokenRepository.create({
      userId,
      orgId: null,
      name: data.name,
      tokenHash,
      tokenPrefix: TOKEN_PREFIX_LIVE,
      tokenSuffix,
      scopes: data.scopes,
      projectIds,
      expiresAt: data.expiresAt || null,
    });

    return {
      ...toResponse(token),
      token: fullToken, // Only returned on creation
    };
  }

  async createOrganizationToken(
    userId: string,
    orgId: string,
    data: CreateTokenRequest
  ): Promise<ApiTokenCreateResponse> {
    await this.requireOrgAdmin(userId, orgId);
    const projectIds = data.projectIds ?? [PROJECT_ACCESS_ALL];

    const activeCount = await this.tokenRepository.countActiveByOrganizationId(orgId);
    if (activeCount >= this.config.maxTokensPerUser) {
      throw ApiTokenErrors.TOKEN_LIMIT_REACHED;
    }

    await this.validateRequestedProjectIds(userId, projectIds, orgId);

    const randomPart = randomBytes(this.config.tokenLength).toString('hex');
    const fullToken = `${TOKEN_PREFIX_LIVE}${randomPart}`;
    const tokenHash = this.hashToken(fullToken);
    const tokenSuffix = randomPart.slice(-4);

    const token = await this.tokenRepository.create({
      userId,
      orgId,
      name: data.name,
      tokenHash,
      tokenPrefix: TOKEN_PREFIX_LIVE,
      tokenSuffix,
      scopes: data.scopes,
      projectIds,
      expiresAt: data.expiresAt || null,
    });

    return {
      ...toResponse(token),
      token: fullToken,
    };
  }

  /**
   * Validate an API token and return its details
   * Also records usage
   */
  async validateToken(token: string, ip?: string): Promise<ValidatedApiToken> {
    // Check format
    if (!token.startsWith(TOKEN_PREFIX_LIVE)) {
      throw ApiTokenErrors.TOKEN_INVALID;
    }

    // Hash and lookup
    const tokenHash = this.hashToken(token);
    const dbToken = await this.tokenRepository.findByHash(tokenHash);

    if (!dbToken) {
      throw ApiTokenErrors.TOKEN_INVALID;
    }

    // Record usage asynchronously (don't await)
    this.tokenRepository.recordUsage(dbToken.id, ip).catch(() => {
      // Ignore usage recording errors
    });

    return {
      id: dbToken.id,
      userId: dbToken.userId,
      orgId: dbToken.orgId,
      name: dbToken.name,
      scopes: dbToken.scopes as ApiTokenScope[],
      projectIds: await this.resolveAuthorizedProjectIds(dbToken),
    };
  }

  /**
   * List all tokens for a user
   */
  async listTokens(userId: string): Promise<ApiTokenListResponse> {
    const tokens = await this.tokenRepository.findByUserId(userId);

    return {
      tokens: tokens.map(toResponse),
      total: tokens.length,
    };
  }

  /**
   * List active tokens for a user
   */
  async listActiveTokens(userId: string): Promise<ApiTokenListResponse> {
    const tokens = await this.tokenRepository.findActiveByUserId(userId);

    return {
      tokens: tokens.map(toResponse),
      total: tokens.length,
    };
  }

  async listOrganizationTokens(userId: string, orgId: string): Promise<ApiTokenListResponse> {
    await this.requireOrgAdmin(userId, orgId);
    const tokens = await this.tokenRepository.findByOrganizationId(orgId);

    return {
      tokens: tokens.map(toResponse),
      total: tokens.length,
    };
  }

  async listActiveOrganizationTokens(userId: string, orgId: string): Promise<ApiTokenListResponse> {
    await this.requireOrgAdmin(userId, orgId);
    const tokens = await this.tokenRepository.findActiveByOrganizationId(orgId);

    return {
      tokens: tokens.map(toResponse),
      total: tokens.length,
    };
  }

  /**
   * Get a specific token by ID
   * User must own the token
   */
  async getToken(tokenId: string, userId: string): Promise<ApiTokenResponse> {
    const token = await this.tokenRepository.findById(tokenId);

    if (!token) {
      throw ApiTokenErrors.TOKEN_NOT_FOUND;
    }

    if (token.userId !== userId || token.orgId !== null) {
      throw ApiTokenErrors.NOT_AUTHORIZED;
    }

    return toResponse(token);
  }

  async getOrganizationToken(
    tokenId: string,
    userId: string,
    orgId: string
  ): Promise<ApiTokenResponse> {
    await this.requireOrgAdmin(userId, orgId);

    const token = await this.tokenRepository.findById(tokenId);

    if (!token) {
      throw ApiTokenErrors.TOKEN_NOT_FOUND;
    }

    if (token.orgId !== orgId) {
      throw ApiTokenErrors.NOT_AUTHORIZED;
    }

    return toResponse(token);
  }

  /**
   * Revoke a token
   * User must own the token
   */
  async revokeToken(tokenId: string, userId: string, reason?: string): Promise<ApiTokenResponse> {
    // Check ownership
    const belongs = await this.tokenRepository.belongsToUser(tokenId, userId);
    if (!belongs) {
      throw ApiTokenErrors.NOT_AUTHORIZED;
    }

    const token = await this.tokenRepository.revoke(tokenId, reason);

    if (!token) {
      throw ApiTokenErrors.TOKEN_NOT_FOUND;
    }

    return toResponse(token);
  }

  async revokeOrganizationToken(
    tokenId: string,
    userId: string,
    orgId: string,
    reason?: string
  ): Promise<ApiTokenResponse> {
    await this.requireOrgAdmin(userId, orgId);

    const belongs = await this.tokenRepository.belongsToOrganization(tokenId, orgId);
    if (!belongs) {
      throw ApiTokenErrors.NOT_AUTHORIZED;
    }

    const token = await this.tokenRepository.revoke(tokenId, reason);

    if (!token) {
      throw ApiTokenErrors.TOKEN_NOT_FOUND;
    }

    return toResponse(token);
  }

  /**
   * Delete a token permanently
   * User must own the token
   */
  async deleteToken(tokenId: string, userId: string): Promise<void> {
    // Check ownership
    const belongs = await this.tokenRepository.belongsToUser(tokenId, userId);
    if (!belongs) {
      throw ApiTokenErrors.NOT_AUTHORIZED;
    }

    const deleted = await this.tokenRepository.delete(tokenId);

    if (!deleted) {
      throw ApiTokenErrors.TOKEN_NOT_FOUND;
    }
  }

  async deleteOrganizationToken(tokenId: string, userId: string, orgId: string): Promise<void> {
    await this.requireOrgAdmin(userId, orgId);

    const belongs = await this.tokenRepository.belongsToOrganization(tokenId, orgId);
    if (!belongs) {
      throw ApiTokenErrors.NOT_AUTHORIZED;
    }

    const deleted = await this.tokenRepository.delete(tokenId);

    if (!deleted) {
      throw ApiTokenErrors.TOKEN_NOT_FOUND;
    }
  }

  /**
   * Delete all tokens for a user (for account deletion)
   */
  async deleteAllTokens(userId: string): Promise<number> {
    return this.tokenRepository.deleteAllForUser(userId);
  }

  /**
   * Check if a token has a specific scope
   */
  hasScope(tokenScopes: ApiTokenScope[], requiredScope: ApiTokenScope): boolean {
    return tokenScopes.includes(requiredScope);
  }

  /**
   * Check if a token has all required scopes
   */
  hasAllScopes(tokenScopes: ApiTokenScope[], requiredScopes: ApiTokenScope[]): boolean {
    return requiredScopes.every((scope) => tokenScopes.includes(scope));
  }

  /**
   * Get service configuration
   */
  getConfig(): Readonly<ApiTokenServiceConfig> {
    return { ...this.config };
  }

  /**
   * Hash a token using SHA-256
   */
  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }
}
