import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import type {
  OrganizationRepository,
  OrganizationCreateData,
  OrganizationUpdateData,
  SafeOrganization,
  OrganizationMembership,
  SafeOrgMember,
  SafeOrgInvite,
} from '../repositories/OrganizationRepository.js';
import type { UserRepository } from '../repositories/UserRepository.js';
import type { EmailService } from './EmailService.js';
import { generateSlug, SLUG_REGEX } from '../db/schema/projects.js';

export class OrganizationError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly statusCode: number = 400
  ) {
    super(message);
    this.name = 'OrganizationError';
  }
}

export const OrganizationErrors = {
  NOT_FOUND: new OrganizationError('Organization not found', 'ORG_NOT_FOUND', 404),
  NOT_AUTHORIZED: new OrganizationError(
    'Not authorized to access this organization',
    'NOT_AUTHORIZED',
    403
  ),
  ADMIN_REQUIRED: new OrganizationError(
    'Organization admin or owner access is required',
    'ORG_ADMIN_REQUIRED',
    403
  ),
  OWNER_REQUIRED: new OrganizationError(
    'Organization owner access is required',
    'ORG_OWNER_REQUIRED',
    403
  ),
  SLUG_TAKEN: new OrganizationError('Organization slug is already taken', 'ORG_SLUG_TAKEN', 409),
  NAME_REQUIRED: new OrganizationError('Organization name is required', 'ORG_NAME_REQUIRED', 400),
  MEMBER_ALREADY_EXISTS: new OrganizationError(
    'User is already a member of this organization',
    'ORG_MEMBER_EXISTS',
    409
  ),
  MEMBER_NOT_FOUND: new OrganizationError(
    'Organization member not found',
    'ORG_MEMBER_NOT_FOUND',
    404
  ),
  CANNOT_MODIFY_OWNER: new OrganizationError(
    'Owner membership cannot be modified here',
    'ORG_OWNER_IMMUTABLE',
    400
  ),
  INVITE_ALREADY_EXISTS: new OrganizationError(
    'A pending invite already exists for this email',
    'ORG_INVITE_EXISTS',
    409
  ),
  INVITE_NOT_FOUND: new OrganizationError('Invite not found', 'ORG_INVITE_NOT_FOUND', 404),
  INVITE_INVALID: new OrganizationError('Invite is invalid or expired', 'ORG_INVITE_INVALID', 400),
  INVITE_EMAIL_MISMATCH: new OrganizationError(
    'Invite email does not match the authenticated user',
    'ORG_INVITE_EMAIL_MISMATCH',
    403
  ),
  EMAIL_SERVICE_UNAVAILABLE: new OrganizationError(
    'Email service is unavailable',
    'EMAIL_SERVICE_UNAVAILABLE',
    503
  ),
} as const;

export const createOrganizationSchema = z.object({
  name: z.string().min(1).max(255),
  slug: z
    .string()
    .min(1)
    .max(255)
    .regex(SLUG_REGEX, 'Slug must contain only lowercase letters, numbers, and hyphens')
    .optional(),
});

export const updateOrganizationSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  slug: z
    .string()
    .min(1)
    .max(255)
    .regex(SLUG_REGEX, 'Slug must contain only lowercase letters, numbers, and hyphens')
    .optional(),
});

export const inviteOrganizationMemberSchema = z.object({
  email: z.string().email().max(255),
  role: z.enum(['admin', 'member', 'viewer']).default('member'),
});

export const updateOrganizationMemberRoleSchema = z.object({
  role: z.enum(['admin', 'member', 'viewer']),
});

export interface OrganizationServiceConfig {
  inviteExpiryHours: number;
  appBaseUrl: string;
}

const DEFAULT_CONFIG: OrganizationServiceConfig = {
  inviteExpiryHours: 72,
  appBaseUrl: 'http://localhost:3000',
};

export interface OrganizationResponse {
  id: string;
  ownerId: string;
  name: string;
  slug: string;
  plan: string;
  role?: 'owner' | 'admin' | 'member' | 'viewer';
  createdAt: Date;
  updatedAt: Date;
}

interface BaseWorkspaceResponse {
  id: string;
  orgId: string | null;
  type: 'personal' | 'organization';
  name: string;
  slug: string;
  role: 'owner' | 'admin' | 'member' | 'viewer';
}

export interface PersonalWorkspaceResponse extends BaseWorkspaceResponse {
  orgId: null;
  type: 'personal';
  ownerId: string;
  plan: null;
  createdAt: null;
  updatedAt: null;
}

export interface OrganizationWorkspaceResponse extends BaseWorkspaceResponse {
  orgId: string;
  type: 'organization';
  ownerId: string;
  plan: string;
  createdAt: Date;
  updatedAt: Date;
}

export type WorkspaceResponse = PersonalWorkspaceResponse | OrganizationWorkspaceResponse;

export interface OrganizationMemberResponse {
  orgId: string;
  userId: string;
  role: 'owner' | 'admin' | 'member' | 'viewer';
  joinedAt: Date;
  createdAt: Date;
  email: string;
  name: string | null;
}

export interface OrganizationInviteResponse {
  id: string;
  orgId: string;
  email: string;
  role: 'owner' | 'admin' | 'member' | 'viewer';
  status: 'pending' | 'accepted' | 'declined' | 'revoked' | 'expired';
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface InvitePreviewResponse {
  id: string;
  orgId: string;
  organizationName: string;
  organizationSlug: string;
  email: string;
  role: 'owner' | 'admin' | 'member' | 'viewer';
  status: 'pending' | 'accepted' | 'declined' | 'revoked' | 'expired';
  expiresAt: Date;
}

function toResponse(
  org: SafeOrganization,
  role?: OrganizationMembership['role']
): OrganizationResponse {
  return {
    id: org.id,
    ownerId: org.ownerId,
    name: org.name,
    slug: org.slug,
    plan: org.plan,
    role,
    createdAt: org.createdAt,
    updatedAt: org.updatedAt,
  };
}

function createPersonalWorkspaceResponse(userId: string): PersonalWorkspaceResponse {
  return {
    id: 'personal',
    orgId: null,
    type: 'personal',
    name: 'Personal',
    slug: 'personal',
    role: 'owner',
    ownerId: userId,
    plan: null,
    createdAt: null,
    updatedAt: null,
  };
}

function toWorkspaceResponse(
  org: SafeOrganization,
  role?: OrganizationMembership['role']
): OrganizationWorkspaceResponse {
  return {
    id: org.id,
    orgId: org.id,
    type: 'organization',
    name: org.name,
    slug: org.slug,
    role: role ?? 'member',
    ownerId: org.ownerId,
    plan: org.plan,
    createdAt: org.createdAt,
    updatedAt: org.updatedAt,
  };
}

function toMemberResponse(member: SafeOrgMember): OrganizationMemberResponse {
  return {
    orgId: member.orgId,
    userId: member.userId,
    role: member.role,
    joinedAt: member.joinedAt,
    createdAt: member.createdAt,
    email: member.email,
    name: member.name,
  };
}

function toInviteResponse(invite: SafeOrgInvite): OrganizationInviteResponse {
  return {
    id: invite.id,
    orgId: invite.orgId,
    email: invite.email,
    role: invite.role,
    status: invite.status,
    expiresAt: invite.expiresAt,
    createdAt: invite.createdAt,
    updatedAt: invite.updatedAt,
  };
}

export class OrganizationService {
  private readonly config: OrganizationServiceConfig;

  constructor(
    private readonly organizationRepository: OrganizationRepository,
    private readonly userRepository: UserRepository,
    private readonly emailService?: EmailService,
    config?: Partial<OrganizationServiceConfig>
  ) {
    this.config = {
      inviteExpiryHours: config?.inviteExpiryHours ?? DEFAULT_CONFIG.inviteExpiryHours,
      appBaseUrl: config?.appBaseUrl ?? DEFAULT_CONFIG.appBaseUrl,
    };
  }

  private async requireMembership(userId: string, orgId: string): Promise<OrganizationMembership> {
    const membership = await this.organizationRepository.findByIdForUser(userId, orgId);
    if (!membership) {
      throw OrganizationErrors.NOT_FOUND;
    }
    return membership;
  }

  private async requireAdmin(userId: string, orgId: string): Promise<OrganizationMembership> {
    const membership = await this.requireMembership(userId, orgId);
    if (membership.role !== 'owner' && membership.role !== 'admin') {
      throw OrganizationErrors.ADMIN_REQUIRED;
    }
    return membership;
  }

  private async requireOwner(userId: string, orgId: string): Promise<OrganizationMembership> {
    const membership = await this.requireMembership(userId, orgId);
    if (membership.role !== 'owner') {
      throw OrganizationErrors.OWNER_REQUIRED;
    }
    return membership;
  }

  private async ensureSlugAvailable(slug: string, excludeId?: string): Promise<void> {
    const available = await this.organizationRepository.isSlugAvailable(slug, excludeId);
    if (!available) {
      throw OrganizationErrors.SLUG_TAKEN;
    }
  }

  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  private buildInviteUrl(token: string): string {
    return `${this.config.appBaseUrl.replace(/\/$/, '')}/invites/${token}`;
  }

  async createOrganization(
    userId: string,
    input: z.infer<typeof createOrganizationSchema>
  ): Promise<OrganizationResponse> {
    const validated = createOrganizationSchema.parse(input);
    const slug = validated.slug || generateSlug(validated.name);

    await this.ensureSlugAvailable(slug);

    const createData: OrganizationCreateData = {
      ownerId: userId,
      name: validated.name,
      slug,
    };

    const organization = await this.organizationRepository.create(createData);
    return toResponse(organization, 'owner');
  }

  async checkSlugAvailability(
    userId: string,
    slug: string,
    excludeOrgId?: string
  ): Promise<boolean> {
    if (excludeOrgId) {
      await this.requireAdmin(userId, excludeOrgId);
    }

    return this.organizationRepository.isSlugAvailable(slug, excludeOrgId);
  }

  async listOrganizations(userId: string): Promise<OrganizationResponse[]> {
    const memberships = await this.organizationRepository.listForUser(userId);
    return memberships.map((membership) => toResponse(membership, membership.role));
  }

  async listWorkspaces(userId: string): Promise<WorkspaceResponse[]> {
    const memberships = await this.organizationRepository.listForUser(userId);

    return [
      createPersonalWorkspaceResponse(userId),
      ...memberships.map((membership) => toWorkspaceResponse(membership, membership.role)),
    ];
  }

  async getOrganization(userId: string, orgId: string): Promise<OrganizationResponse> {
    const membership = await this.requireMembership(userId, orgId);
    return toResponse(membership, membership.role);
  }

  async getOrganizationBySlug(userId: string, slug: string): Promise<OrganizationResponse> {
    const membership = await this.organizationRepository.findBySlugForUser(userId, slug);

    if (!membership) {
      throw OrganizationErrors.NOT_FOUND;
    }

    return toResponse(membership, membership.role);
  }

  async updateOrganization(
    userId: string,
    orgId: string,
    input: z.infer<typeof updateOrganizationSchema>
  ): Promise<OrganizationResponse> {
    const validated = updateOrganizationSchema.parse(input);
    const membership = await this.requireAdmin(userId, orgId);

    if (validated.slug) {
      await this.ensureSlugAvailable(validated.slug, orgId);
    }

    const updateData: OrganizationUpdateData = {};
    if (validated.name !== undefined) updateData.name = validated.name;
    if (validated.slug !== undefined) updateData.slug = validated.slug;

    const updated = await this.organizationRepository.update(orgId, updateData);
    if (!updated) {
      throw OrganizationErrors.NOT_FOUND;
    }

    return toResponse(updated, membership.role);
  }

  async deleteOrganization(userId: string, orgId: string): Promise<void> {
    await this.requireOwner(userId, orgId);
    const deleted = await this.organizationRepository.softDelete(orgId);
    if (!deleted) {
      throw OrganizationErrors.NOT_FOUND;
    }
  }

  async listMembers(userId: string, orgId: string): Promise<OrganizationMemberResponse[]> {
    await this.requireMembership(userId, orgId);
    const members = await this.organizationRepository.listMembers(orgId);
    return members.map(toMemberResponse);
  }

  async updateMemberRole(
    userId: string,
    orgId: string,
    memberUserId: string,
    input: z.infer<typeof updateOrganizationMemberRoleSchema>
  ): Promise<OrganizationMemberResponse> {
    updateOrganizationMemberRoleSchema.parse(input);
    await this.requireAdmin(userId, orgId);

    const existing = await this.organizationRepository.findMember(orgId, memberUserId);
    if (!existing) {
      throw OrganizationErrors.MEMBER_NOT_FOUND;
    }
    if (existing.role === 'owner') {
      throw OrganizationErrors.CANNOT_MODIFY_OWNER;
    }

    const updated = await this.organizationRepository.updateMemberRole(
      orgId,
      memberUserId,
      input.role
    );
    if (!updated) {
      throw OrganizationErrors.MEMBER_NOT_FOUND;
    }

    return toMemberResponse(updated);
  }

  async removeMember(userId: string, orgId: string, memberUserId: string): Promise<void> {
    await this.requireAdmin(userId, orgId);

    const existing = await this.organizationRepository.findMember(orgId, memberUserId);
    if (!existing) {
      throw OrganizationErrors.MEMBER_NOT_FOUND;
    }
    if (existing.role === 'owner') {
      throw OrganizationErrors.CANNOT_MODIFY_OWNER;
    }

    const removed = await this.organizationRepository.removeMember(orgId, memberUserId);
    if (!removed) {
      throw OrganizationErrors.MEMBER_NOT_FOUND;
    }
  }

  async listInvites(userId: string, orgId: string): Promise<OrganizationInviteResponse[]> {
    await this.requireAdmin(userId, orgId);
    const invites = await this.organizationRepository.listInvites(orgId);
    return invites.map(toInviteResponse);
  }

  async inviteMember(
    userId: string,
    orgId: string,
    input: z.infer<typeof inviteOrganizationMemberSchema>
  ): Promise<OrganizationInviteResponse> {
    const validated = inviteOrganizationMemberSchema.parse(input);
    await this.requireAdmin(userId, orgId);

    const organization = await this.organizationRepository.findById(orgId);
    if (!organization) {
      throw OrganizationErrors.NOT_FOUND;
    }

    const invitedUser = await this.userRepository.findByEmail(validated.email);
    if (invitedUser) {
      const existingMember = await this.organizationRepository.findMember(orgId, invitedUser.id);
      if (existingMember) {
        throw OrganizationErrors.MEMBER_ALREADY_EXISTS;
      }
    }

    const existingInvite = await this.organizationRepository.findPendingInviteByEmail(
      orgId,
      validated.email
    );
    if (existingInvite && existingInvite.expiresAt > new Date()) {
      throw OrganizationErrors.INVITE_ALREADY_EXISTS;
    }

    if (!this.emailService || !this.emailService.isReady()) {
      throw OrganizationErrors.EMAIL_SERVICE_UNAVAILABLE;
    }

    const rawToken = randomBytes(32).toString('hex');
    const invite = await this.organizationRepository.createInvite({
      orgId,
      email: validated.email,
      role: validated.role,
      invitedByUserId: userId,
      tokenHash: this.hashToken(rawToken),
      expiresAt: new Date(Date.now() + this.config.inviteExpiryHours * 60 * 60 * 1000),
    });

    const inviter = await this.userRepository.findById(userId);
    const emailResult = await this.emailService.sendOrganizationInviteEmail({
      email: invite.email,
      invitedByName: inviter?.name ?? null,
      organizationName: organization.name,
      role: invite.role,
      inviteUrl: this.buildInviteUrl(rawToken),
      expiresInHours: this.config.inviteExpiryHours,
    });

    if (!emailResult.success) {
      throw OrganizationErrors.EMAIL_SERVICE_UNAVAILABLE;
    }

    return toInviteResponse(invite);
  }

  async revokeInvite(
    userId: string,
    orgId: string,
    inviteId: string
  ): Promise<OrganizationInviteResponse> {
    await this.requireAdmin(userId, orgId);

    const invite = await this.organizationRepository.findInviteById(inviteId);
    if (!invite || invite.orgId !== orgId) {
      throw OrganizationErrors.INVITE_NOT_FOUND;
    }

    const updated = await this.organizationRepository.updateInvite(inviteId, {
      status: 'revoked',
      revokedAt: new Date(),
    });

    if (!updated) {
      throw OrganizationErrors.INVITE_NOT_FOUND;
    }

    return toInviteResponse(updated);
  }

  async getInvitePreview(token: string): Promise<InvitePreviewResponse> {
    const invite = await this.organizationRepository.findInviteByTokenHash(this.hashToken(token));
    if (!invite) {
      throw OrganizationErrors.INVITE_NOT_FOUND;
    }

    const organization = await this.organizationRepository.findById(invite.orgId);
    if (!organization) {
      throw OrganizationErrors.NOT_FOUND;
    }

    const status =
      invite.expiresAt <= new Date() && invite.status === 'pending' ? 'expired' : invite.status;

    return {
      id: invite.id,
      orgId: invite.orgId,
      organizationName: organization.name,
      organizationSlug: organization.slug,
      email: invite.email,
      role: invite.role,
      status,
      expiresAt: invite.expiresAt,
    };
  }

  async acceptInvite(userId: string, token: string): Promise<OrganizationResponse> {
    const invite = await this.organizationRepository.findInviteByTokenHash(this.hashToken(token));
    if (!invite || invite.status !== 'pending' || invite.expiresAt <= new Date()) {
      throw OrganizationErrors.INVITE_INVALID;
    }

    const user = await this.userRepository.findById(userId);
    if (!user) {
      throw OrganizationErrors.NOT_AUTHORIZED;
    }

    if (user.email.toLowerCase() !== invite.email.toLowerCase()) {
      throw OrganizationErrors.INVITE_EMAIL_MISMATCH;
    }

    const existingMember = await this.organizationRepository.findMember(invite.orgId, userId);
    if (!existingMember) {
      await this.organizationRepository.addMember({
        orgId: invite.orgId,
        userId,
        role: invite.role,
      });
    }

    await this.organizationRepository.updateInvite(invite.id, {
      status: 'accepted',
      acceptedByUserId: userId,
      acceptedAt: new Date(),
    });

    const membership = await this.requireMembership(userId, invite.orgId);
    return toResponse(membership, membership.role);
  }

  async declineInvite(userId: string, token: string): Promise<OrganizationInviteResponse> {
    const invite = await this.organizationRepository.findInviteByTokenHash(this.hashToken(token));
    if (!invite || invite.status !== 'pending' || invite.expiresAt <= new Date()) {
      throw OrganizationErrors.INVITE_INVALID;
    }

    const user = await this.userRepository.findById(userId);
    if (!user) {
      throw OrganizationErrors.NOT_AUTHORIZED;
    }

    if (user.email.toLowerCase() !== invite.email.toLowerCase()) {
      throw OrganizationErrors.INVITE_EMAIL_MISMATCH;
    }

    const updated = await this.organizationRepository.updateInvite(invite.id, {
      status: 'declined',
      declinedAt: new Date(),
    });

    if (!updated) {
      throw OrganizationErrors.INVITE_NOT_FOUND;
    }

    return toInviteResponse(updated);
  }
}
