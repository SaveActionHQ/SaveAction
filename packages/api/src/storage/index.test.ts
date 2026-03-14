/**
 * Tests for Storage Factory
 *
 * Tests createStorageService() factory function and env validation.
 */

import { describe, it, expect, vi } from 'vitest';
import { createStorageService } from './index.js';
import { LocalStorageProvider } from './LocalStorageProvider.js';
import { S3StorageProvider } from './S3StorageProvider.js';
import type { Env } from '../config/env.js';

// Mock S3StorageProvider to avoid real S3Client creation
vi.mock('./S3StorageProvider.js', () => ({
  S3StorageProvider: vi.fn().mockImplementation(() => ({
    init: vi.fn(),
    upload: vi.fn(),
    download: vi.fn(),
    getStream: vi.fn(),
    getSignedUrl: vi.fn(),
    delete: vi.fn(),
    deletePrefix: vi.fn(),
    exists: vi.fn(),
    list: vi.fn(),
  })),
}));

function createMockEnv(overrides: Partial<Env> = {}): Env {
  return {
    NODE_ENV: 'test',
    API_PORT: 3001,
    DATABASE_URL: 'postgresql://test',
    JWT_SECRET: 'secret',
    JWT_REFRESH_SECRET: 'refresh-secret',
    REDIS_URL: 'redis://localhost',
    LOG_LEVEL: 'info',
    STORAGE_PROVIDER: 'local',
    S3_ENDPOINT: '',
    S3_BUCKET: '',
    S3_ACCESS_KEY: '',
    S3_SECRET_KEY: '',
    S3_REGION: 'us-east-1',
    S3_FORCE_PATH_STYLE: false,
    TEST_FILES_STORAGE_PATH: './storage/test-files',
    ...overrides,
  } as Env;
}

describe('createStorageService', () => {
  it('should create LocalStorageProvider for local provider', () => {
    const env = createMockEnv({ STORAGE_PROVIDER: 'local' });
    const service = createStorageService(env);
    expect(service).toBeInstanceOf(LocalStorageProvider);
  });

  it('should default to local provider', () => {
    const env = createMockEnv();
    const service = createStorageService(env);
    expect(service).toBeInstanceOf(LocalStorageProvider);
  });

  it('should create S3StorageProvider for s3 provider', () => {
    const env = createMockEnv({
      STORAGE_PROVIDER: 's3',
      S3_BUCKET: 'my-bucket',
      S3_ACCESS_KEY: 'key',
      S3_SECRET_KEY: 'secret',
      S3_ENDPOINT: 'http://localhost:9000',
      S3_REGION: 'us-east-1',
      S3_FORCE_PATH_STYLE: true,
    });

    createStorageService(env);

    expect(S3StorageProvider).toHaveBeenCalledWith({
      bucket: 'my-bucket',
      region: 'us-east-1',
      endpoint: 'http://localhost:9000',
      accessKeyId: 'key',
      secretAccessKey: 'secret',
      forcePathStyle: true,
    });
  });

  it('should throw if S3_BUCKET is missing for s3 provider', () => {
    const env = createMockEnv({
      STORAGE_PROVIDER: 's3',
      S3_BUCKET: '',
      S3_ACCESS_KEY: 'key',
      S3_SECRET_KEY: 'secret',
    });

    expect(() => createStorageService(env)).toThrow('S3_BUCKET is required');
  });

  it('should throw if S3_ACCESS_KEY is missing for s3 provider', () => {
    const env = createMockEnv({
      STORAGE_PROVIDER: 's3',
      S3_BUCKET: 'bucket',
      S3_ACCESS_KEY: '',
      S3_SECRET_KEY: 'secret',
    });

    expect(() => createStorageService(env)).toThrow('S3_ACCESS_KEY is required');
  });

  it('should throw if S3_SECRET_KEY is missing for s3 provider', () => {
    const env = createMockEnv({
      STORAGE_PROVIDER: 's3',
      S3_BUCKET: 'bucket',
      S3_ACCESS_KEY: 'key',
      S3_SECRET_KEY: '',
    });

    expect(() => createStorageService(env)).toThrow('S3_SECRET_KEY is required');
  });
});
