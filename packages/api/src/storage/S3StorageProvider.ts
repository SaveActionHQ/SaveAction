/**
 * S3 Storage Provider
 *
 * Implements StorageService using S3-compatible object storage.
 * Works with RustFS (self-hosted), AWS S3, and Cloudflare R2.
 */

import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  CreateBucketCommand,
  HeadBucketCommand,
  type S3ClientConfig,
} from '@aws-sdk/client-s3';
import { getSignedUrl as awsGetSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Readable } from 'node:stream';
import type { StorageService, StorageFileInfo } from './StorageService.js';

export interface S3StorageOptions {
  bucket: string;
  region?: string;
  endpoint?: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle?: boolean;
}

export class S3StorageProvider implements StorageService {
  private readonly client: S3Client;
  private readonly bucket: string;

  /**
   * Validate and sanitize an S3 key to prevent path traversal or injection.
   * Keys must not contain '..' segments, start with '/', or contain null bytes.
   */
  private validateKey(key: string): string {
    if (!key || key.includes('\0')) {
      throw new Error('Invalid storage key: contains null bytes');
    }
    // Normalize and reject path traversal
    const normalized = key.replace(/\\/g, '/');
    if (normalized.includes('..') || normalized.startsWith('/')) {
      throw new Error('Invalid storage key: path traversal detected');
    }
    return normalized;
  }

  constructor(options: S3StorageOptions) {
    this.bucket = options.bucket;

    const config: S3ClientConfig = {
      region: options.region || 'us-east-1',
      credentials: {
        accessKeyId: options.accessKeyId,
        secretAccessKey: options.secretAccessKey,
      },
      forcePathStyle: options.forcePathStyle ?? false,
    };

    if (options.endpoint) {
      config.endpoint = options.endpoint;
    }

    this.client = new S3Client(config);
  }

  async init(): Promise<void> {
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
    } catch (error: any) {
      if (error.name === 'NotFound' || error.$metadata?.httpStatusCode === 404) {
        await this.client.send(new CreateBucketCommand({ Bucket: this.bucket }));
      } else {
        throw error;
      }
    }
  }

  async upload(key: string, data: Buffer | Readable, contentType: string): Promise<void> {
    const safeKey = this.validateKey(key);
    let body: Buffer | Readable;

    if (Buffer.isBuffer(data)) {
      body = data;
    } else {
      // Collect stream into buffer for S3 upload
      const chunks: Buffer[] = [];
      for await (const chunk of data) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      body = Buffer.concat(chunks);
    }

    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: safeKey,
        Body: body,
        ContentType: contentType,
      })
    );
  }

  async download(key: string): Promise<Buffer> {
    const safeKey = this.validateKey(key);
    const response = await this.client.send(
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: safeKey,
      })
    );

    const stream = response.Body as Readable;
    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
  }

  async getStream(key: string): Promise<Readable> {
    const safeKey = this.validateKey(key);
    const response = await this.client.send(
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: safeKey,
      })
    );

    return response.Body as Readable;
  }

  async getSignedUrl(key: string, expiresIn: number = 3600): Promise<string> {
    const safeKey = this.validateKey(key);
    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: safeKey,
    });

    return awsGetSignedUrl(this.client, command, { expiresIn });
  }

  async delete(key: string): Promise<void> {
    const safeKey = this.validateKey(key);
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: safeKey,
      })
    );
  }

  async deletePrefix(prefix: string): Promise<void> {
    let continuationToken: string | undefined;

    do {
      const response = await this.client.send(
        new ListObjectsV2Command({
          Bucket: this.bucket,
          Prefix: prefix,
          ContinuationToken: continuationToken,
        })
      );

      if (response.Contents) {
        for (const obj of response.Contents) {
          if (obj.Key) {
            await this.client.send(
              new DeleteObjectCommand({
                Bucket: this.bucket,
                Key: obj.Key,
              })
            );
          }
        }
      }

      continuationToken = response.NextContinuationToken;
    } while (continuationToken);
  }

  async exists(key: string): Promise<boolean> {
    const safeKey = this.validateKey(key);
    try {
      await this.client.send(
        new HeadObjectCommand({
          Bucket: this.bucket,
          Key: safeKey,
        })
      );
      return true;
    } catch (error: any) {
      if (error.name === 'NotFound' || error.$metadata?.httpStatusCode === 404) {
        return false;
      }
      throw error;
    }
  }

  async list(prefix: string): Promise<StorageFileInfo[]> {
    const results: StorageFileInfo[] = [];
    let continuationToken: string | undefined;

    do {
      const response = await this.client.send(
        new ListObjectsV2Command({
          Bucket: this.bucket,
          Prefix: prefix,
          ContinuationToken: continuationToken,
        })
      );

      if (response.Contents) {
        for (const obj of response.Contents) {
          if (obj.Key) {
            results.push({
              key: obj.Key,
              size: obj.Size ?? 0,
              lastModified: obj.LastModified ?? new Date(),
            });
          }
        }
      }

      continuationToken = response.NextContinuationToken;
    } while (continuationToken);

    return results;
  }
}
