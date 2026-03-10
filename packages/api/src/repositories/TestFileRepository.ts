/**
 * Test File Repository
 *
 * Data access layer for test fixture file operations.
 * Files are stored on disk; metadata is stored in PostgreSQL.
 */

import { eq, and } from 'drizzle-orm';
import { testFiles, type TestFile } from '../db/schema/test-files.js';
import type { Database } from '../db/index.js';

/**
 * Test file creation data
 */
export interface TestFileCreateData {
  userId: string; 
  testId: string;
  filename: string;
  originalName: string;
  mimeType: string;
  size: number;
  storagePath: string;
}

/**
 * Test File Repository class
 */
export class TestFileRepository {
  constructor(private readonly db: Database) {}

  /** 
   * Create a new test file record
   */
  async create(data: TestFileCreateData): Promise<TestFile> {
    const [result] = await this.db
      .insert(testFiles)
      .values({
        userId: data.userId,
        testId: data.testId,
        filename: data.filename,
        originalName: data.originalName,
        mimeType: data.mimeType,
        size: data.size,
        storagePath: data.storagePath,
      })
      .returning();
    return result;
  }

  /**
   * Find a file by ID and user
   */
  async findByIdAndUser(id: string, userId: string): Promise<TestFile | undefined> {
    const [result] = await this.db
      .select()
      .from(testFiles)
      .where(and(eq(testFiles.id, id), eq(testFiles.userId, userId)));
    return result;
  }

  /**
   * List all files for a test
   */
  async findByTestId(testId: string): Promise<TestFile[]> {
    return this.db
      .select()
      .from(testFiles)
      .where(eq(testFiles.testId, testId));
  }

  /**
   * Find a specific file by test ID and filename
   */
  async findByTestIdAndFilename(testId: string, filename: string): Promise<TestFile | undefined> {
    const [result] = await this.db
      .select()
      .from(testFiles)
      .where(and(eq(testFiles.testId, testId), eq(testFiles.filename, filename)));
    return result;
  }

  /**
   * Delete a file record by ID and user
   */
  async delete(id: string, userId: string): Promise<boolean> {
    const result = await this.db
      .delete(testFiles)
      .where(and(eq(testFiles.id, id), eq(testFiles.userId, userId)));
    return (result.rowCount ?? 0) > 0;
  }

  /**
   * Delete all files for a test
   */
  async deleteByTestId(testId: string): Promise<number> {
    const result = await this.db
      .delete(testFiles)
      .where(eq(testFiles.testId, testId));
    return result.rowCount ?? 0;
  }
}
