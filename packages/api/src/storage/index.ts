/**
 * Storage Module
 *
 * Factory function to create the appropriate StorageService based on environment config.
 * Re-exports all storage types.
 */

export type { StorageService, StorageFileInfo } from './StorageService.js';
export { LocalStorageProvider } from './LocalStorageProvider.js';
export { S3StorageProvider, type S3StorageOptions } from './S3StorageProvider.js';

import type { Env } from '../config/env.js';
import type { StorageService } from './StorageService.js';
import { LocalStorageProvider } from './LocalStorageProvider.js';
import { S3StorageProvider } from './S3StorageProvider.js';

/**
 * Create a StorageService based on environment configuration.
 *
 * - `local`: Uses filesystem at the configured base path (default: ./storage)
 * - `s3`: Uses S3-compatible storage (RustFS, AWS S3, Cloudflare R2)
 */
export function createStorageService(env: Env): StorageService {
  if (env.STORAGE_PROVIDER === 's3') {
    if (!env.S3_BUCKET) {
      throw new Error('S3_BUCKET is required when STORAGE_PROVIDER=s3');
    }
    if (!env.S3_ACCESS_KEY) {
      throw new Error('S3_ACCESS_KEY is required when STORAGE_PROVIDER=s3');
    }
    if (!env.S3_SECRET_KEY) {
      throw new Error('S3_SECRET_KEY is required when STORAGE_PROVIDER=s3');
    }

    return new S3StorageProvider({
      bucket: env.S3_BUCKET,
      region: env.S3_REGION,
      endpoint: env.S3_ENDPOINT,
      accessKeyId: env.S3_ACCESS_KEY,
      secretAccessKey: env.S3_SECRET_KEY,
      forcePathStyle: env.S3_FORCE_PATH_STYLE,
    });
  }

  // Local filesystem provider — use a common base path
  return new LocalStorageProvider('./storage');
}
