/**
 * Tests for S3StorageProvider
 *
 * Mocks the AWS SDK S3Client to test provider logic without a real S3/RustFS instance.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Readable } from 'node:stream';

// Mock AWS SDK before importing the provider
vi.mock('@aws-sdk/client-s3', () => {
  const S3Client = vi.fn().mockImplementation(() => ({
    send: vi.fn(),
  }));
  const PutObjectCommand = vi.fn();
  const GetObjectCommand = vi.fn();
  const DeleteObjectCommand = vi.fn();
  const HeadObjectCommand = vi.fn();
  const ListObjectsV2Command = vi.fn();
  const CreateBucketCommand = vi.fn();
  const HeadBucketCommand = vi.fn();

  return {
    S3Client,
    PutObjectCommand,
    GetObjectCommand,
    DeleteObjectCommand,
    HeadObjectCommand,
    ListObjectsV2Command,
    CreateBucketCommand,
    HeadBucketCommand,
  };
});

vi.mock('@aws-sdk/s3-request-presigner', () => ({
  getSignedUrl: vi.fn().mockResolvedValue('https://signed-url.example.com/test'),
}));

import { S3StorageProvider } from './S3StorageProvider.js';
import { S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl as awsGetSignedUrl } from '@aws-sdk/s3-request-presigner';

describe('S3StorageProvider', () => {
  let provider: S3StorageProvider;
  let mockSend: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();

    provider = new S3StorageProvider({
      bucket: 'test-bucket',
      region: 'us-east-1',
      endpoint: 'http://localhost:9000',
      accessKeyId: 'testkey',
      secretAccessKey: 'testsecret',
      forcePathStyle: true,
    });

    // Get the mock send function from the created client
    const clientInstance = (S3Client as any).mock.results[0].value;
    mockSend = clientInstance.send;
  });

  describe('constructor', () => {
    it('should create an S3Client with the provided options', () => {
      expect(S3Client).toHaveBeenCalledWith(
        expect.objectContaining({
          region: 'us-east-1',
          endpoint: 'http://localhost:9000',
          forcePathStyle: true,
          credentials: {
            accessKeyId: 'testkey',
            secretAccessKey: 'testsecret',
          },
        })
      );
    });
  });

  describe('init', () => {
    it('should not create bucket if it already exists', async () => {
      mockSend.mockResolvedValue({});

      await provider.init();

      // Only HeadBucket called, no CreateBucket
      expect(mockSend).toHaveBeenCalledTimes(1);
    });

    it('should create bucket if it does not exist', async () => {
      const notFoundError = new Error('NotFound') as any;
      notFoundError.name = 'NotFound';
      mockSend
        .mockRejectedValueOnce(notFoundError) // HeadBucket fails
        .mockResolvedValueOnce({}); // CreateBucket succeeds

      await provider.init();

      // HeadBucket + CreateBucket
      expect(mockSend).toHaveBeenCalledTimes(2);
    });

    it('should create bucket on 404 status code', async () => {
      const error = new Error('Not Found') as any;
      error.$metadata = { httpStatusCode: 404 };
      mockSend.mockRejectedValueOnce(error).mockResolvedValueOnce({});

      await provider.init();

      expect(mockSend).toHaveBeenCalledTimes(2);
    });

    it('should throw on other errors', async () => {
      mockSend.mockRejectedValue(new Error('Network error'));

      await expect(provider.init()).rejects.toThrow('Network error');
    });
  });

  describe('upload', () => {
    it('should upload a buffer', async () => {
      mockSend.mockResolvedValue({});
      const data = Buffer.from('test content');

      await provider.upload('videos/test.webm', data, 'video/webm');

      expect(mockSend).toHaveBeenCalledTimes(1);
    });

    it('should upload a readable stream by collecting into buffer', async () => {
      mockSend.mockResolvedValue({});
      const stream = Readable.from(Buffer.from('stream data'));

      await provider.upload('test.txt', stream, 'text/plain');

      expect(mockSend).toHaveBeenCalledTimes(1);
    });
  });

  describe('download', () => {
    it('should download and return a buffer', async () => {
      const readable = Readable.from(Buffer.from('downloaded'));
      mockSend.mockResolvedValue({ Body: readable });

      const result = await provider.download('test.txt');

      expect(result.toString('utf-8')).toBe('downloaded');
    });
  });

  describe('getStream', () => {
    it('should return the S3 response body as a stream', async () => {
      const readable = Readable.from(Buffer.from('streamed'));
      mockSend.mockResolvedValue({ Body: readable });

      const stream = await provider.getStream('test.txt');

      const chunks: Buffer[] = [];
      for await (const chunk of stream) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      expect(Buffer.concat(chunks).toString('utf-8')).toBe('streamed');
    });
  });

  describe('getSignedUrl', () => {
    it('should call AWS getSignedUrl presigner', async () => {
      const url = await provider.getSignedUrl('test.txt', 600);

      expect(url).toBe('https://signed-url.example.com/test');
      expect(awsGetSignedUrl).toHaveBeenCalledWith(expect.anything(), expect.anything(), {
        expiresIn: 600,
      });
    });

    it('should default to 3600 seconds expiry', async () => {
      await provider.getSignedUrl('test.txt');

      expect(awsGetSignedUrl).toHaveBeenCalledWith(expect.anything(), expect.anything(), {
        expiresIn: 3600,
      });
    });
  });

  describe('delete', () => {
    it('should send DeleteObjectCommand', async () => {
      mockSend.mockResolvedValue({});

      await provider.delete('test.txt');

      expect(mockSend).toHaveBeenCalledTimes(1);
    });
  });

  describe('deletePrefix', () => {
    it('should list and delete all objects with prefix', async () => {
      mockSend
        // First call: ListObjectsV2
        .mockResolvedValueOnce({
          Contents: [{ Key: 'prefix/a.txt' }, { Key: 'prefix/b.txt' }],
          NextContinuationToken: undefined,
        })
        // Delete calls
        .mockResolvedValueOnce({})
        .mockResolvedValueOnce({});

      await provider.deletePrefix('prefix/');

      // 1 list + 2 deletes
      expect(mockSend).toHaveBeenCalledTimes(3);
    });

    it('should handle pagination', async () => {
      mockSend
        // Page 1
        .mockResolvedValueOnce({
          Contents: [{ Key: 'prefix/a.txt' }],
          NextContinuationToken: 'token1',
        })
        // Delete from page 1
        .mockResolvedValueOnce({})
        // Page 2
        .mockResolvedValueOnce({
          Contents: [{ Key: 'prefix/b.txt' }],
          NextContinuationToken: undefined,
        })
        // Delete from page 2
        .mockResolvedValueOnce({});

      await provider.deletePrefix('prefix/');

      // 2 list + 2 deletes
      expect(mockSend).toHaveBeenCalledTimes(4);
    });
  });

  describe('exists', () => {
    it('should return true when HeadObject succeeds', async () => {
      mockSend.mockResolvedValue({});

      expect(await provider.exists('test.txt')).toBe(true);
    });

    it('should return false for NotFound', async () => {
      const error = new Error('NotFound') as any;
      error.name = 'NotFound';
      mockSend.mockRejectedValue(error);

      expect(await provider.exists('missing.txt')).toBe(false);
    });

    it('should return false for 404 status code', async () => {
      const error = new Error('Not Found') as any;
      error.$metadata = { httpStatusCode: 404 };
      mockSend.mockRejectedValue(error);

      expect(await provider.exists('missing.txt')).toBe(false);
    });

    it('should throw for other errors', async () => {
      mockSend.mockRejectedValue(new Error('Network error'));

      await expect(provider.exists('test.txt')).rejects.toThrow('Network error');
    });
  });

  describe('list', () => {
    it('should return files with metadata', async () => {
      const lastModified = new Date('2025-01-15T00:00:00Z');
      mockSend.mockResolvedValue({
        Contents: [
          { Key: 'videos/run-1.webm', Size: 1000, LastModified: lastModified },
          { Key: 'videos/run-2.webm', Size: 2000, LastModified: lastModified },
        ],
        NextContinuationToken: undefined,
      });

      const files = await provider.list('videos');

      expect(files).toHaveLength(2);
      expect(files[0]).toEqual({
        key: 'videos/run-1.webm',
        size: 1000,
        lastModified,
      });
    });

    it('should handle empty results', async () => {
      mockSend.mockResolvedValue({
        Contents: undefined,
        NextContinuationToken: undefined,
      });

      const files = await provider.list('empty');
      expect(files).toEqual([]);
    });

    it('should paginate through results', async () => {
      mockSend
        .mockResolvedValueOnce({
          Contents: [{ Key: 'prefix/a.txt', Size: 100, LastModified: new Date() }],
          NextContinuationToken: 'token1',
        })
        .mockResolvedValueOnce({
          Contents: [{ Key: 'prefix/b.txt', Size: 200, LastModified: new Date() }],
          NextContinuationToken: undefined,
        });

      const files = await provider.list('prefix');
      expect(files).toHaveLength(2);
    });
  });

  describe('key validation', () => {
    it('should reject keys with path traversal', async () => {
      await expect(
        provider.upload('../escape.txt', Buffer.from('bad'), 'text/plain')
      ).rejects.toThrow('path traversal');
    });

    it('should reject keys starting with /', async () => {
      await expect(provider.download('/etc/passwd')).rejects.toThrow('path traversal');
    });

    it('should reject keys with null bytes', async () => {
      await expect(provider.exists('test\0.txt')).rejects.toThrow('null bytes');
    });

    it('should reject empty keys', async () => {
      await expect(provider.delete('')).rejects.toThrow('null bytes');
    });
  });
});
