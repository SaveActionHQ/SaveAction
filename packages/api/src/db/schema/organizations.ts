import { pgEnum, pgTable, uuid, varchar, timestamp, index, uniqueIndex } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { users } from './users.js';

/**
 * Organization membership role enum.
 *
 * Roles are ordered by privilege level:
 * viewer < member < admin < owner
 */
export const orgRoleEnum = pgEnum('org_role', ['owner', 'admin', 'member', 'viewer']);

/**
 * Organization invite lifecycle enum.
 */
export const orgInviteStatusEnum = pgEnum('org_invite_status', [
  'pending',
  'accepted',
  'declined',
  'revoked',
  'expired',
]);

/**
 * Organizations table.
 *
 * Design notes:
 * - Organizations are optional. Every user still has a personal workspace.
 * - Slug is globally unique and used as the organization workspace identifier.
 * - Soft delete preserves audit history and allows guarded cleanup.
 */
export const organizations = pgTable(
  'organizations',
  {
    id: uuid('id').primaryKey().defaultRandom(),

    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),

    name: varchar('name', { length: 255 }).notNull(),
    slug: varchar('slug', { length: 255 }).notNull(),
    plan: varchar('plan', { length: 50 }).notNull().default('free'),

    deletedAt: timestamp('deleted_at', { withTimezone: true }),

    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex('organizations_slug_unique_idx').on(sql`LOWER(${table.slug})`),
    index('organizations_owner_id_idx')
      .on(table.ownerId)
      .where(sql`${table.deletedAt} IS NULL`),
    index('organizations_deleted_at_idx')
      .on(table.deletedAt)
      .where(sql`${table.deletedAt} IS NOT NULL`),
  ]
);

/**
 * Organization members table.
 *
 * Every organization has exactly one owner membership row plus any number of
 * additional members with scoped roles.
 */
export const orgMembers = pgTable(
  'org_members',
  {
    id: uuid('id').primaryKey().defaultRandom(),

    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),

    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),

    role: orgRoleEnum('role').notNull().default('member'),
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('org_members_org_user_unique_idx').on(table.orgId, table.userId),
    index('org_members_user_id_idx').on(table.userId),
    index('org_members_org_role_idx').on(table.orgId, table.role),
  ]
);

/**
 * Organization invites table.
 *
 * Invite tokens are hashed at rest so links can be revoked without storing the
 * raw secret in the database.
 */
export const orgInvites = pgTable(
  'org_invites',
  {
    id: uuid('id').primaryKey().defaultRandom(),

    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),

    email: varchar('email', { length: 255 }).notNull(),
    role: orgRoleEnum('role').notNull().default('member'),

    invitedByUserId: uuid('invited_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),

    acceptedByUserId: uuid('accepted_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),

    tokenHash: varchar('token_hash', { length: 255 }).notNull(),
    status: orgInviteStatusEnum('status').notNull().default('pending'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    declinedAt: timestamp('declined_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),

    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex('org_invites_token_hash_unique_idx').on(table.tokenHash),
    index('org_invites_org_status_idx').on(table.orgId, table.status),
    index('org_invites_email_idx').on(sql`LOWER(${table.email})`),
    index('org_invites_expires_at_idx').on(table.expiresAt),
  ]
);

export type Organization = typeof organizations.$inferSelect;
export type NewOrganization = typeof organizations.$inferInsert;

export type OrgMember = typeof orgMembers.$inferSelect;
export type NewOrgMember = typeof orgMembers.$inferInsert;

export type OrgInvite = typeof orgInvites.$inferSelect;
export type NewOrgInvite = typeof orgInvites.$inferInsert;
