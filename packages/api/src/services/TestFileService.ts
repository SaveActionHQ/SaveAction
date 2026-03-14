/**
 * Test File Service
 *
 * Business logic for test fixture file management.
 * Handles file upload, download, and deletion with disk storage.
 */

import * as fs from 'fs';
import * as path from 'path';
import { z } from 'zod';
import type { TestFileRepository, TestFileCreateData } from '../repositories/TestFileRepository.js';
import type { TestRepository } from '../repositories/TestRepository.js';
import type { TestFile } from '../db/schema/test-files.js';
import type { StorageService } from '../storage/index.js';

/**
 * Test File Service Error
 */
export class TestFileError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly statusCode: number = 400
  ) {
    super(message);
    this.name = 'TestFileError';
  }
}

/**
 * Predefined Test File errors
 */
export const TestFileErrors = {
  NOT_FOUND: new TestFileError('Test file not found', 'TEST_FILE_NOT_FOUND', 404),
  TEST_NOT_FOUND: new TestFileError('Test not found', 'TEST_NOT_FOUND', 404),
  NOT_AUTHORIZED: new TestFileError('Not authorized', 'NOT_AUTHORIZED', 403),
  FILE_TOO_LARGE: new TestFileError('File exceeds maximum size of 10MB', 'FILE_TOO_LARGE', 400),
  INVALID_MIME_TYPE: new TestFileError('File type not allowed', 'INVALID_MIME_TYPE', 400),
  FILE_LIMIT_REACHED: new TestFileError(
    'Maximum number of files per test (20) reached',
    'FILE_LIMIT_REACHED',
    400
  ),
} as const;

/** Maximum file size: 10MB */
const MAX_FILE_SIZE = 10 * 1024 * 1024;

/** Maximum files per test */
const MAX_FILES_PER_TEST = 20;

/**
 * Test file upload data
 */
export const uploadTestFileSchema = z.object({
  filename: z.string().min(1).max(255),
  mimeType: z.string().min(1).max(100),
  size: z.number().int().positive(),
});

/**
 * Test file response type (API-safe)
 */
export interface TestFileResponse {
  id: string;
  testId: string;
  filename: string;
  originalName: string;
  mimeType: string;
  size: number;
  createdAt: Date;
}

function toResponse(file: TestFile): TestFileResponse {
  return {
    id: file.id,
    testId: file.testId,
    filename: file.filename,
    originalName: file.originalName,
    mimeType: file.mimeType,
    size: file.size,
    createdAt: file.createdAt,
  };
}

/**
 * Test File Service class
 */
export class TestFileService {
  private readonly storageBasePath: string;

  constructor(
    private readonly testFileRepository: TestFileRepository,
    private readonly testRepository: TestRepository,
    storageBasePath?: string,
    private readonly storage?: StorageService
  ) {
    this.storageBasePath = storageBasePath || './storage/test-files';
  }

  /**
   * Upload a file for a test
   */
  async uploadFile(
    userId: string,
    testId: string,
    filename: string,
    mimeType: string,
    fileBuffer: Buffer,
    originalName?: string
  ): Promise<TestFileResponse> {
    // Verify test exists and belongs to user
    const test = await this.testRepository.findByIdAndUser(testId, userId);
    if (!test) {
      throw TestFileErrors.TEST_NOT_FOUND;
    }

    // Check file size
    if (fileBuffer.length > MAX_FILE_SIZE) {
      throw TestFileErrors.FILE_TOO_LARGE;
    }

    // Check file count limit
    const existingFiles = await this.testFileRepository.findByTestId(testId);
    if (existingFiles.length >= MAX_FILES_PER_TEST) {
      throw TestFileErrors.FILE_LIMIT_REACHED;
    }

    // Sanitize filename
    const sanitizedFilename = path.basename(filename).replace(/[^a-zA-Z0-9._-]/g, '_');

    // If a file with the same name already exists, replace it
    const existing = await this.testFileRepository.findByTestIdAndFilename(
      testId,
      sanitizedFilename
    );
    if (existing) {
      // Delete old file from disk
      this.deleteFileFromDisk(existing.storagePath);
      // Delete old record
      await this.testFileRepository.delete(existing.id, userId);
    }

    // Store file via storage service or local filesystem
    const storageKey = `test-files/${testId}/${sanitizedFilename}`;
    if (this.storage) {
      await this.storage.upload(storageKey, fileBuffer, mimeType);
    } else {
      const storageDir = path.join(this.storageBasePath, testId);
      if (!fs.existsSync(storageDir)) {
        fs.mkdirSync(storageDir, { recursive: true });
      }
      const storagePath = path.join(storageDir, sanitizedFilename);
      fs.writeFileSync(storagePath, fileBuffer);
    }

    // Create database record
    const createData: TestFileCreateData = {
      userId,
      testId,
      filename: sanitizedFilename,
      originalName: originalName || filename,
      mimeType,
      size: fileBuffer.length,
      storagePath: storageKey,
    };

    const record = await this.testFileRepository.create(createData);
    return toResponse(record);
  }

  /**
   * List files for a test
   */
  async listFiles(userId: string, testId: string): Promise<TestFileResponse[]> {
    const test = await this.testRepository.findByIdAndUser(testId, userId);
    if (!test) {
      throw TestFileErrors.TEST_NOT_FOUND;
    }

    const files = await this.testFileRepository.findByTestId(testId);
    return files.map(toResponse);
  }

  /**
   * Delete a test file
   */
  async deleteFile(userId: string, fileId: string): Promise<void> {
    const file = await this.testFileRepository.findByIdAndUser(fileId, userId);
    if (!file) {
      throw TestFileErrors.NOT_FOUND;
    }

    // Delete from disk
    this.deleteFileFromDisk(file.storagePath);

    // Delete from database
    await this.testFileRepository.delete(fileId, userId);
  }

  /**
   * Get the directory path where test files are stored for a given test
   */
  getTestFilesDir(testId: string): string {
    return path.join(this.storageBasePath, testId);
  }

  /**
   * Delete file from storage safely
   */
  private deleteFileFromDisk(storagePath: string): void {
    if (this.storage) {
      this.storage.delete(storagePath).catch(() => {
        // Non-critical: file may already be removed
      });
      return;
    }
    try {
      const fullPath = path.resolve(process.cwd(), storagePath);
      if (fs.existsSync(fullPath)) {
        fs.unlinkSync(fullPath);
      }
    } catch {
      // Non-critical: file may already be removed
    }
  }
}
