import {
  index,
  integer,
  pgEnum,
  pgTable,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { users } from './users.js';

export const extensionAuthSessionStatusEnum = pgEnum('extension_auth_session_status', [
  'pending',
  'approved',
  'cancelled',
]);

/**
 * Extension auth sessions power the browser-extension account handshake.
 *
 * The session ID is the unguessable public identifier shared between the extension poller
 * and the approval page. Refresh-token revocation is enforced via tokenVersion + revokedAt.
 */
export const extensionAuthSessions = pgTable(
  'extension_auth_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sessionId: varchar('session_id', { length: 64 }).notNull(),
    source: varchar('source', { length: 50 }).notNull(),
    verificationCode: varchar('verification_code', { length: 32 }).notNull(),
    status: extensionAuthSessionStatusEnum('status').notNull().default('pending'),
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { withTimezone: true }),
    tokenVersion: integer('token_version').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('extension_auth_sessions_session_id_unique_idx').on(table.sessionId),
    index('extension_auth_sessions_status_idx').on(table.status, table.expiresAt),
    index('extension_auth_sessions_approved_by_idx').on(table.approvedByUserId),
    index('extension_auth_sessions_refresh_active_idx')
      .on(table.refreshTokenExpiresAt)
      .where(sql`${table.revokedAt} IS NULL AND ${table.status} = 'approved'`),
  ]
);

export type ExtensionAuthSession = typeof extensionAuthSessions.$inferSelect;
export type NewExtensionAuthSession = typeof extensionAuthSessions.$inferInsert;
export type ExtensionAuthSessionStatus = (typeof extensionAuthSessionStatusEnum.enumValues)[number];
