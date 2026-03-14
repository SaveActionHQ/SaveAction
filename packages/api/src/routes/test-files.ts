/**
 * Test File Routes
 *
 * Handles test fixture file upload, listing, and deletion.
 * All routes require JWT authentication.
 *
 * Routes are registered under /api/v1/projects/:projectId/tests/:testId/files
 */

import type { FastifyPluginAsync, FastifyReply } from 'fastify';
import { TestFileService, TestFileError } from '../services/TestFileService.js';
import { TestFileRepository } from '../repositories/TestFileRepository.js';
import { TestRepository } from '../repositories/TestRepository.js';
import type { Database } from '../db/index.js';
import type { StorageService } from '../storage/index.js';
import { z } from 'zod';

/**
 * Test file routes options
 */
interface TestFileRoutesOptions {
  db: Database;
  storageBasePath?: string;
  storage?: StorageService;
}

/**
 * Handle TestFile errors
 */
function handleTestFileError(error: unknown, reply: FastifyReply): FastifyReply {
  if (error instanceof TestFileError) {
    return reply.status(error.statusCode).send({
      success: false,
      error: {
        code: error.code,
        message: error.message,
      },
    });
  }

  if (error instanceof z.ZodError) {
    return reply.status(400).send({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid request data',
        details: error.errors,
      },
    });
  }

  console.error('Unexpected TestFile error:', error);
  return reply.status(500).send({
    success: false,
    error: {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred',
    },
  });
}

/**
 * Test file routes plugin
 */
const testFileRoutes: FastifyPluginAsync<TestFileRoutesOptions> = async (fastify, options) => {
  const { db, storageBasePath, storage } = options;

  const testFileRepository = new TestFileRepository(db);
  const testRepository = new TestRepository(db);
  const testFileService = new TestFileService(
    testFileRepository,
    testRepository,
    storageBasePath,
    storage
  );

  // All routes require authentication
  fastify.addHook('onRequest', async (request, reply) => {
    await fastify.authenticate(request, reply);
  });

  /**
   * POST /projects/:projectId/tests/:testId/files - Upload a test file
   *
   * Accepts multipart/form-data with a single 'file' field
   */
  fastify.post<{
    Params: { projectId: string; testId: string };
    Querystring: { targetFilename?: string };
  }>(
    '/',
    {
      schema: {
        consumes: ['multipart/form-data'],
        params: {
          type: 'object',
          required: ['projectId', 'testId'],
          properties: {
            projectId: { type: 'string', format: 'uuid' },
            testId: { type: 'string', format: 'uuid' },
          },
        },
        querystring: {
          type: 'object',
          properties: {
            targetFilename: { type: 'string', maxLength: 255 },
          },
        },
      },
    },
    async (request, reply) => {
      try {
        const userId = (request.user as { sub: string }).sub;
        const { testId } = request.params;
        const { targetFilename } = request.query;

        // Get the uploaded file from multipart
        const data = await request.file();
        if (!data) {
          return reply.status(400).send({
            success: false,
            error: { code: 'NO_FILE', message: 'No file uploaded' },
          });
        }

        // Read file into buffer
        const chunks: Buffer[] = [];
        for await (const chunk of data.file) {
          chunks.push(chunk);
        }
        const fileBuffer = Buffer.concat(chunks);

        // Use targetFilename if provided (maps uploaded file to recording's expected filename)
        const storeAsFilename = targetFilename || data.filename;

        const result = await testFileService.uploadFile(
          userId,
          testId,
          storeAsFilename,
          data.mimetype,
          fileBuffer,
          data.filename
        );

        return reply.status(201).send({ success: true, data: result });
      } catch (error) {
        return handleTestFileError(error, reply);
      }
    }
  );

  /**
   * GET /projects/:projectId/tests/:testId/files - List test files
   */
  fastify.get<{
    Params: { projectId: string; testId: string };
  }>(
    '/',
    {
      schema: {
        params: {
          type: 'object',
          required: ['projectId', 'testId'],
          properties: {
            projectId: { type: 'string', format: 'uuid' },
            testId: { type: 'string', format: 'uuid' },
          },
        },
      },
    },
    async (request, reply) => {
      try {
        const userId = (request.user as { sub: string }).sub;
        const { testId } = request.params;

        const files = await testFileService.listFiles(userId, testId);
        return reply.send({ success: true, data: files });
      } catch (error) {
        return handleTestFileError(error, reply);
      }
    }
  );

  /**
   * DELETE /projects/:projectId/tests/:testId/files/:fileId - Delete a test file
   */
  fastify.delete<{
    Params: { projectId: string; testId: string; fileId: string };
  }>(
    '/:fileId',
    {
      schema: {
        params: {
          type: 'object',
          required: ['projectId', 'testId', 'fileId'],
          properties: {
            projectId: { type: 'string', format: 'uuid' },
            testId: { type: 'string', format: 'uuid' },
            fileId: { type: 'string', format: 'uuid' },
          },
        },
      },
    },
    async (request, reply) => {
      try {
        const userId = (request.user as { sub: string }).sub;
        const { fileId } = request.params;

        await testFileService.deleteFile(userId, fileId);
        return reply.send({ success: true });
      } catch (error) {
        return handleTestFileError(error, reply);
      }
    }
  );
};

export default testFileRoutes;
