/**
 * Cleanup Processor
 *
 * Processes cleanup jobs for:
 * - orphaned-runs: Mark stale "running" runs as failed (timeout cleanup)
 * - old-videos: Delete video files older than retention period
 * - old-screenshots: Delete screenshot files older than retention period
 *
 * Note: expired-tokens cleanup is not needed since we use JWT refresh tokens
 * which are stateless and self-expiring.
 */

import type { Job } from 'bullmq';
import type { CleanupJobData, CleanupJobResult } from './types.js';
import type { Database } from '../db/index.js';
import { RunRepository } from '../repositories/RunRepository.js';
import type { StorageService } from '../storage/index.js';

/**
 * Logger interface (injected from worker)
 */
export interface CleanupLogger {
  info: (message: string, data?: Record<string, unknown>) => void;
  error: (message: string, error?: Error, data?: Record<string, unknown>) => void;
  warn: (message: string, data?: Record<string, unknown>) => void;
  debug: (message: string, data?: Record<string, unknown>) => void;
}

/**
 * Options for creating the cleanup processor
 */
export interface CleanupProcessorOptions {
  db: Database;
  logger: CleanupLogger;
  /** Storage service for file operations */
  storage: StorageService;
  /** Default timeout for orphaned runs in ms (default: 10 minutes) */
  runTimeoutMs?: number;
  /** Max age for videos in days (default: 30) */
  videoRetentionDays?: number;
  /** Max age for screenshots in days (default: 30) */
  screenshotRetentionDays?: number;
}

/**
 * Default timeout for orphaned runs (10 minutes)
 */
const DEFAULT_RUN_TIMEOUT_MS = 10 * 60 * 1000;

/**
 * Default video retention (30 days)
 */
const DEFAULT_VIDEO_RETENTION_DAYS = 30;

/**
 * Default screenshot retention (30 days)
 */
const DEFAULT_SCREENSHOT_RETENTION_DAYS = 30;

/**
 * Create the cleanup processor function
 */
export function createCleanupProcessor(options: CleanupProcessorOptions) {
  const {
    db,
    logger,
    storage,
    runTimeoutMs = DEFAULT_RUN_TIMEOUT_MS,
    videoRetentionDays = DEFAULT_VIDEO_RETENTION_DAYS,
    screenshotRetentionDays = DEFAULT_SCREENSHOT_RETENTION_DAYS,
  } = options;

  const runRepository = new RunRepository(db);

  return async (job: Job<CleanupJobData>): Promise<CleanupJobResult> => {
    const { cleanupType, maxAgeDays } = job.data;

    logger.info('Processing cleanup job', {
      jobId: job.id,
      cleanupType,
      maxAgeDays,
    });

    const errors: string[] = [];
    let itemsProcessed = 0;
    let itemsDeleted = 0;

    try {
      switch (cleanupType) {
        case 'orphaned-runs':
          {
            const result = await cleanupOrphanedRuns(runRepository, runTimeoutMs, logger);
            itemsProcessed = result.found;
            itemsDeleted = result.cleaned;
          }
          break;

        case 'old-videos':
          {
            const retentionDays = maxAgeDays ?? videoRetentionDays;
            const result = await cleanupOldFiles(
              runRepository,
              storage,
              'videos',
              retentionDays,
              logger
            );
            itemsProcessed = result.found;
            itemsDeleted = result.deleted;
            errors.push(...result.errors);
          }
          break;

        case 'old-screenshots':
          {
            const retentionDays = maxAgeDays ?? screenshotRetentionDays;
            const result = await cleanupOldFiles(
              runRepository,
              storage,
              'screenshots',
              retentionDays,
              logger
            );
            itemsProcessed = result.found;
            itemsDeleted = result.deleted;
            errors.push(...result.errors);
          }
          break;

        case 'expired-tokens':
          // JWT refresh tokens are stateless and self-expiring, no cleanup needed
          logger.info('expired-tokens cleanup skipped (using JWT refresh tokens)', {
            jobId: job.id,
          });
          break;

        default:
          throw new Error(`Unknown cleanup type: ${cleanupType}`);
      }

      logger.info('Cleanup job completed', {
        jobId: job.id,
        cleanupType,
        itemsProcessed,
        itemsDeleted,
        errorCount: errors.length,
      });

      return {
        cleanupType,
        itemsProcessed,
        itemsDeleted,
        errors,
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      logger.error('Cleanup job failed', error instanceof Error ? error : undefined, {
        jobId: job.id,
        cleanupType,
      });

      return {
        cleanupType,
        itemsProcessed,
        itemsDeleted,
        errors: [...errors, errorMessage],
      };
    }
  };
}

/**
 * Clean up orphaned runs (running past timeout)
 * Marks them as failed with appropriate error message
 */
async function cleanupOrphanedRuns(
  runRepository: RunRepository,
  timeoutMs: number,
  logger: CleanupLogger
): Promise<{ found: number; cleaned: number }> {
  // Find runs that have been "running" for longer than the timeout
  const orphanedRuns = await runRepository.findOrphanedRuns(timeoutMs);

  logger.info('Found orphaned runs', {
    count: orphanedRuns.length,
    timeoutMs,
  });

  let cleaned = 0;
  for (const run of orphanedRuns) {
    try {
      await runRepository.update(run.id, {
        status: 'failed',
        errorMessage: 'Run timed out or was orphaned (worker/API restart)',
        completedAt: new Date(),
      });
      cleaned++;

      logger.debug('Cleaned orphaned run', {
        runId: run.id,
        userId: run.userId,
        startedAt: run.startedAt,
      });
    } catch (error) {
      logger.error('Failed to clean orphaned run', error instanceof Error ? error : undefined, {
        runId: run.id,
      });
    }
  }

  return { found: orphanedRuns.length, cleaned };
}

/**
 * Clean up old files (videos or screenshots) that exceed retention period.
 * Uses StorageService.list() to enumerate files, then deletes old ones.
 */
async function cleanupOldFiles(
  runRepository: RunRepository,
  storage: StorageService,
  prefix: 'videos' | 'screenshots',
  retentionDays: number,
  logger: CleanupLogger
): Promise<{ found: number; deleted: number; errors: string[] }> {
  const errors: string[] = [];
  let found = 0;
  let deleted = 0;

  const cutoffDate = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
  const videoExtensions = ['.webm', '.mp4'];
  const screenshotExtensions = ['.png', '.jpg', '.jpeg'];
  const allowedExtensions = prefix === 'videos' ? videoExtensions : screenshotExtensions;

  try {
    const files = await storage.list(prefix);

    for (const file of files) {
      const ext = file.key.substring(file.key.lastIndexOf('.'));
      if (!allowedExtensions.includes(ext)) continue;

      found++;

      if (file.lastModified < cutoffDate) {
        // Extract run ID from key for active run protection
        const filename = file.key.split('/').pop() || '';
        const runIdMatch = filename.match(/^run-([a-zA-Z0-9-]+)/);
        const runId = runIdMatch?.[1];

        let shouldDelete = true;
        if (runId) {
          const run = await runRepository.findById(runId);
          if (run && run.status === 'running') {
            shouldDelete = false;
            logger.debug(`Skipping ${prefix} file for active run`, { runId, key: file.key });
          }
        }

        if (shouldDelete) {
          try {
            await storage.delete(file.key);
            deleted++;
            logger.debug(`Deleted old ${prefix} file`, {
              key: file.key,
              age: Math.floor((Date.now() - file.lastModified.getTime()) / (24 * 60 * 60 * 1000)),
            });
          } catch (error) {
            const msg = `Failed to delete ${file.key}: ${error instanceof Error ? error.message : String(error)}`;
            errors.push(msg);
            logger.warn(`Failed to delete ${prefix} file`, { key: file.key });
          }
        }
      }
    }
  } catch (error: any) {
    // Storage prefix doesn't exist yet — skip
    if (error.code === 'ENOENT' || error.name === 'NoSuchBucket') {
      logger.info(`${prefix} storage not found, skipping cleanup`);
      return { found: 0, deleted: 0, errors: [] };
    }
    throw error;
  }

  logger.info(`${prefix} cleanup completed`, {
    found,
    deleted,
    retentionDays,
    errorCount: errors.length,
  });

  return { found, deleted, errors };
}

/**
 * Run cleanup immediately (for startup cleanup)
 * This is a convenience function for cleaning orphaned runs on API/worker restart
 */
export async function runStartupCleanup(options: {
  db: Database;
  logger: CleanupLogger;
  runTimeoutMs?: number;
}): Promise<{ orphanedRunsCleaned: number }> {
  const { db, logger, runTimeoutMs = DEFAULT_RUN_TIMEOUT_MS } = options;

  logger.info('Running startup cleanup...');

  const runRepository = new RunRepository(db);
  const result = await cleanupOrphanedRuns(runRepository, runTimeoutMs, logger);

  logger.info('Startup cleanup completed', {
    orphanedRunsCleaned: result.cleaned,
  });

  return { orphanedRunsCleaned: result.cleaned };
}
