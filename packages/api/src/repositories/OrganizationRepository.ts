/**
 * Organization Repository
 *
 * Data access layer for organization, membership, and invite operations.
 */

import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import {
  organizations,
  orgInvites,
  orgMembers,
  type Organization,
  type OrgInvite,
} from '../db/schema/organizations.js';
import { users } from '../db/schema/users.js';
import type { Database } from '../db/index.js';

export interface OrganizationCreateData {
  ownerId: string;
  name: string;
  slug: string;
  plan?: string;
}

export interface OrganizationUpdateData {
  name?: string;
  slug?: string;
  plan?: string;
  deletedAt?: Date | null;
}

export interface OrgMemberCreateData {
  orgId: string;
  userId: string;
  role: 'owner' | 'admin' | 'member' | 'viewer';
}

export interface OrgInviteCreateData {
  orgId: string;
  email: string;
  role: 'owner' | 'admin' | 'member' | 'viewer';
  invitedByUserId: string;
  tokenHash: string;
  expiresAt: Date;
}

export interface OrgInviteUpdateData {
  status?: 'pending' | 'accepted' | 'declined' | 'revoked' | 'expired';
  acceptedByUserId?: string | null;
  acceptedAt?: Date | null;
  declinedAt?: Date | null;
  revokedAt?: Date | null;
}

export interface SafeOrganization {
  id: string;
  ownerId: string;
  name: string;
  slug: string;
  plan: string;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface OrganizationMembership extends SafeOrganization {
  role: 'owner' | 'admin' | 'member' | 'viewer';
  joinedAt: Date;
}

export interface SafeOrgMember {
  orgId: string;
  userId: string;
  role: 'owner' | 'admin' | 'member' | 'viewer';
  joinedAt: Date;
  createdAt: Date;
  email: string;
  name: string | null;
}

export interface SafeOrgInvite {
  id: string;
  orgId: string;
  email: string;
  role: 'owner' | 'admin' | 'member' | 'viewer';
  invitedByUserId: string;
  acceptedByUserId: string | null;
  tokenHash: string;
  status: 'pending' | 'accepted' | 'declined' | 'revoked' | 'expired';
  expiresAt: Date;
  acceptedAt: Date | null;
  declinedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

function toSafeOrganization(org: Organization): SafeOrganization {
  return {
    id: org.id,
    ownerId: org.ownerId,
    name: org.name,
    slug: org.slug,
    plan: org.plan,
    deletedAt: org.deletedAt,
    createdAt: org.createdAt,
    updatedAt: org.updatedAt,
  };
}

function toSafeInvite(invite: OrgInvite): SafeOrgInvite {
  return {
    id: invite.id,
    orgId: invite.orgId,
    email: invite.email,
    role: invite.role,
    invitedByUserId: invite.invitedByUserId,
    acceptedByUserId: invite.acceptedByUserId,
    tokenHash: invite.tokenHash,
    status: invite.status,
    expiresAt: invite.expiresAt,
    acceptedAt: invite.acceptedAt,
    declinedAt: invite.declinedAt,
    revokedAt: invite.revokedAt,
    createdAt: invite.createdAt,
    updatedAt: invite.updatedAt,
  };
}

export class OrganizationRepository {
  constructor(private readonly db: Database) {}

  async create(data: OrganizationCreateData): Promise<SafeOrganization> {
    const result = await this.db.transaction(async (tx) => {
      const [organization] = await tx
        .insert(organizations)
        .values({
          ownerId: data.ownerId,
          name: data.name,
          slug: data.slug,
          plan: data.plan ?? 'free',
        })
        .returning();

      await tx.insert(orgMembers).values({
        orgId: organization.id,
        userId: data.ownerId,
        role: 'owner',
      });

      return organization;
    });

    return toSafeOrganization(result);
  }

  async findById(id: string, includeDeleted = false): Promise<SafeOrganization | null> {
    const conditions = includeDeleted
      ? eq(organizations.id, id)
      : and(eq(organizations.id, id), isNull(organizations.deletedAt));

    const result = await this.db.select().from(organizations).where(conditions).limit(1);
    return result[0] ? toSafeOrganization(result[0]) : null;
  }

  async findBySlug(slug: string, includeDeleted = false): Promise<SafeOrganization | null> {
    const conditions = includeDeleted
      ? sql`LOWER(${organizations.slug}) = LOWER(${slug})`
      : and(sql`LOWER(${organizations.slug}) = LOWER(${slug})`, isNull(organizations.deletedAt));

    const result = await this.db.select().from(organizations).where(conditions).limit(1);
    return result[0] ? toSafeOrganization(result[0]) : null;
  }

  async findByIdForUser(userId: string, orgId: string): Promise<OrganizationMembership | null> {
    const result = await this.db
      .select({
        id: organizations.id,
        ownerId: organizations.ownerId,
        name: organizations.name,
        slug: organizations.slug,
        plan: organizations.plan,
        deletedAt: organizations.deletedAt,
        createdAt: organizations.createdAt,
        updatedAt: organizations.updatedAt,
        role: orgMembers.role,
        joinedAt: orgMembers.joinedAt,
      })
      .from(organizations)
      .innerJoin(
        orgMembers,
        and(eq(orgMembers.orgId, organizations.id), eq(orgMembers.userId, userId))
      )
      .where(and(eq(organizations.id, orgId), isNull(organizations.deletedAt)))
      .limit(1);

    if (!result[0]) {
      return null;
    }

    return {
      id: result[0].id,
      ownerId: result[0].ownerId,
      name: result[0].name,
      slug: result[0].slug,
      plan: result[0].plan,
      deletedAt: result[0].deletedAt,
      createdAt: result[0].createdAt,
      updatedAt: result[0].updatedAt,
      role: result[0].role,
      joinedAt: result[0].joinedAt,
    };
  }

  async findBySlugForUser(userId: string, slug: string): Promise<OrganizationMembership | null> {
    const result = await this.db
      .select({
        id: organizations.id,
        ownerId: organizations.ownerId,
        name: organizations.name,
        slug: organizations.slug,
        plan: organizations.plan,
        deletedAt: organizations.deletedAt,
        createdAt: organizations.createdAt,
        updatedAt: organizations.updatedAt,
        role: orgMembers.role,
        joinedAt: orgMembers.joinedAt,
      })
      .from(organizations)
      .innerJoin(
        orgMembers,
        and(eq(orgMembers.orgId, organizations.id), eq(orgMembers.userId, userId))
      )
      .where(
        and(sql`LOWER(${organizations.slug}) = LOWER(${slug})`, isNull(organizations.deletedAt))
      )
      .limit(1);

    if (!result[0]) {
      return null;
    }

    return {
      id: result[0].id,
      ownerId: result[0].ownerId,
      name: result[0].name,
      slug: result[0].slug,
      plan: result[0].plan,
      deletedAt: result[0].deletedAt,
      createdAt: result[0].createdAt,
      updatedAt: result[0].updatedAt,
      role: result[0].role,
      joinedAt: result[0].joinedAt,
    };
  }

  async listForUser(userId: string): Promise<OrganizationMembership[]> {
    const result = await this.db
      .select({
        id: organizations.id,
        ownerId: organizations.ownerId,
        name: organizations.name,
        slug: organizations.slug,
        plan: organizations.plan,
        deletedAt: organizations.deletedAt,
        createdAt: organizations.createdAt,
        updatedAt: organizations.updatedAt,
        role: orgMembers.role,
        joinedAt: orgMembers.joinedAt,
      })
      .from(organizations)
      .innerJoin(
        orgMembers,
        and(eq(orgMembers.orgId, organizations.id), eq(orgMembers.userId, userId))
      )
      .where(isNull(organizations.deletedAt))
      .orderBy(desc(orgMembers.role), organizations.name);

    return result.map((row) => ({
      id: row.id,
      ownerId: row.ownerId,
      name: row.name,
      slug: row.slug,
      plan: row.plan,
      deletedAt: row.deletedAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      role: row.role,
      joinedAt: row.joinedAt,
    }));
  }

  async update(id: string, data: OrganizationUpdateData): Promise<SafeOrganization | null> {
    const result = await this.db
      .update(organizations)
      .set({
        ...(data.name !== undefined && { name: data.name }),
        ...(data.slug !== undefined && { slug: data.slug }),
        ...(data.plan !== undefined && { plan: data.plan }),
        ...(data.deletedAt !== undefined && { deletedAt: data.deletedAt }),
      })
      .where(eq(organizations.id, id))
      .returning();

    return result[0] ? toSafeOrganization(result[0]) : null;
  }

  async softDelete(id: string): Promise<boolean> {
    const result = await this.db
      .update(organizations)
      .set({ deletedAt: new Date() })
      .where(and(eq(organizations.id, id), isNull(organizations.deletedAt)))
      .returning({ id: organizations.id });

    return result.length > 0;
  }

  async isSlugAvailable(slug: string, excludeId?: string): Promise<boolean> {
    const conditions = [
      sql`LOWER(${organizations.slug}) = LOWER(${slug})`,
      isNull(organizations.deletedAt),
    ];

    if (excludeId) {
      conditions.push(sql`${organizations.id} != ${excludeId}`);
    }

    const result = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(organizations)
      .where(and(...conditions));

    return (result[0]?.count ?? 0) === 0;
  }

  async findMember(orgId: string, userId: string): Promise<SafeOrgMember | null> {
    const result = await this.db
      .select({
        orgId: orgMembers.orgId,
        userId: orgMembers.userId,
        role: orgMembers.role,
        joinedAt: orgMembers.joinedAt,
        createdAt: orgMembers.createdAt,
        email: users.email,
        name: users.name,
      })
      .from(orgMembers)
      .innerJoin(users, eq(users.id, orgMembers.userId))
      .where(
        and(eq(orgMembers.orgId, orgId), eq(orgMembers.userId, userId), isNull(users.deletedAt))
      )
      .limit(1);

    return result[0] ?? null;
  }

  async listMembers(orgId: string): Promise<SafeOrgMember[]> {
    const result = await this.db
      .select({
        orgId: orgMembers.orgId,
        userId: orgMembers.userId,
        role: orgMembers.role,
        joinedAt: orgMembers.joinedAt,
        createdAt: orgMembers.createdAt,
        email: users.email,
        name: users.name,
      })
      .from(orgMembers)
      .innerJoin(users, eq(users.id, orgMembers.userId))
      .where(and(eq(orgMembers.orgId, orgId), isNull(users.deletedAt)))
      .orderBy(desc(orgMembers.role), users.email);

    return result;
  }

  async addMember(data: OrgMemberCreateData): Promise<SafeOrgMember | null> {
    await this.db.insert(orgMembers).values({
      orgId: data.orgId,
      userId: data.userId,
      role: data.role,
    });

    return this.findMember(data.orgId, data.userId);
  }

  async updateMemberRole(
    orgId: string,
    userId: string,
    role: 'owner' | 'admin' | 'member' | 'viewer'
  ): Promise<SafeOrgMember | null> {
    await this.db
      .update(orgMembers)
      .set({ role })
      .where(and(eq(orgMembers.orgId, orgId), eq(orgMembers.userId, userId)));

    return this.findMember(orgId, userId);
  }

  async removeMember(orgId: string, userId: string): Promise<boolean> {
    const result = await this.db
      .delete(orgMembers)
      .where(and(eq(orgMembers.orgId, orgId), eq(orgMembers.userId, userId)))
      .returning({ id: orgMembers.id });

    return result.length > 0;
  }

  async countMembers(orgId: string): Promise<number> {
    const result = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(orgMembers)
      .where(eq(orgMembers.orgId, orgId));

    return result[0]?.count ?? 0;
  }

  async createInvite(data: OrgInviteCreateData): Promise<SafeOrgInvite> {
    const result = await this.db
      .insert(orgInvites)
      .values({
        orgId: data.orgId,
        email: data.email.toLowerCase().trim(),
        role: data.role,
        invitedByUserId: data.invitedByUserId,
        tokenHash: data.tokenHash,
        expiresAt: data.expiresAt,
      })
      .returning();

    return toSafeInvite(result[0]);
  }

  async findInviteById(id: string): Promise<SafeOrgInvite | null> {
    const result = await this.db.select().from(orgInvites).where(eq(orgInvites.id, id)).limit(1);
    return result[0] ? toSafeInvite(result[0]) : null;
  }

  async findInviteByTokenHash(tokenHash: string): Promise<SafeOrgInvite | null> {
    const result = await this.db
      .select()
      .from(orgInvites)
      .where(eq(orgInvites.tokenHash, tokenHash))
      .limit(1);

    return result[0] ? toSafeInvite(result[0]) : null;
  }

  async findPendingInviteByEmail(orgId: string, email: string): Promise<SafeOrgInvite | null> {
    const result = await this.db
      .select()
      .from(orgInvites)
      .where(
        and(
          eq(orgInvites.orgId, orgId),
          sql`LOWER(${orgInvites.email}) = LOWER(${email})`,
          eq(orgInvites.status, 'pending')
        )
      )
      .orderBy(desc(orgInvites.createdAt))
      .limit(1);

    return result[0] ? toSafeInvite(result[0]) : null;
  }

  async listInvites(orgId: string): Promise<SafeOrgInvite[]> {
    const result = await this.db
      .select()
      .from(orgInvites)
      .where(eq(orgInvites.orgId, orgId))
      .orderBy(desc(orgInvites.createdAt));

    return result.map(toSafeInvite);
  }

  async updateInvite(id: string, data: OrgInviteUpdateData): Promise<SafeOrgInvite | null> {
    const result = await this.db
      .update(orgInvites)
      .set({
        ...(data.status !== undefined && { status: data.status }),
        ...(data.acceptedByUserId !== undefined && { acceptedByUserId: data.acceptedByUserId }),
        ...(data.acceptedAt !== undefined && { acceptedAt: data.acceptedAt }),
        ...(data.declinedAt !== undefined && { declinedAt: data.declinedAt }),
        ...(data.revokedAt !== undefined && { revokedAt: data.revokedAt }),
      })
      .where(eq(orgInvites.id, id))
      .returning();

    return result[0] ? toSafeInvite(result[0]) : null;
  }
}
