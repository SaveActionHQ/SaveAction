import {
  pgTable,
  uuid,
  varchar,
  timestamp,
  integer,
  index,
} from 'drizzle-orm/pg-core';
import { users } from './users.js';
import { tests } from './tests.js';

/**
 * Test Files table — Stores uploaded test fixture files for file-upload actions.
 *
 * When a recording contains file-upload actions, users upload the actual files
 * needed during test execution. The worker downloads these files and passes
 * them to the runner via testFilesDir.
 *
 * Files are stored on disk at storage/test-files/{testId}/{filename}
 */
export const testFiles = pgTable(
  'test_files',
  {
    id: uuid('id').primaryKey().defaultRandom(),

    // Owner reference
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),

    // Test reference
    testId: uuid('test_id')
      .notNull()
      .references(() => tests.id, { onDelete: 'cascade' }),

    // File metadata
    filename: varchar('filename', { length: 255 }).notNull(),
    originalName: varchar('original_name', { length: 255 }).notNull(),
    mimeType: varchar('mime_type', { length: 100 }).notNull(),
    size: integer('size').notNull(), // File size in bytes
    storagePath: varchar('storage_path', { length: 500 }).notNull(), // Relative path on disk

    // Audit timestamps
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index('test_files_test_id_idx').on(table.testId),
    index('test_files_user_id_idx').on(table.userId),
  ]
);

export type TestFile = typeof testFiles.$inferSelect;
export type NewTestFile = typeof testFiles.$inferInsert;
