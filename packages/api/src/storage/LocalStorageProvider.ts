/**
 * Local Filesystem Storage Provider
 *
 * Implements StorageService using the local filesystem.
 * Used for development and testing when S3/RustFS is not available.
 */

import fs from 'node:fs/promises';
import { createReadStream, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import type { StorageService, StorageFileInfo } from './StorageService.js';

export class LocalStorageProvider implements StorageService {
  constructor(private readonly basePath: string) {
    // Ensure base directory exists
    if (!existsSync(this.basePath)) {
      mkdirSync(this.basePath, { recursive: true });
    }
  }

  async init(): Promise<void> {
    // No-op: directory already created in constructor
  }

  private resolvePath(key: string): string {
    // Prevent null byte injection
    if (key.includes('\0')) {
      throw new Error('Invalid storage key: contains null bytes');
    }
    // Prevent path traversal
    const resolved = path.resolve(this.basePath, key);
    if (!resolved.startsWith(path.resolve(this.basePath))) {
      throw new Error('Invalid storage key: path traversal detected');
    }
    return resolved;
  }

  async upload(key: string, data: Buffer | Readable, _contentType: string): Promise<void> {
    const filePath = this.resolvePath(key);
    const dir = path.dirname(filePath);

    await fs.mkdir(dir, { recursive: true });

    if (Buffer.isBuffer(data)) {
      await fs.writeFile(filePath, data);
    } else {
      // Stream to file
      const chunks: Buffer[] = [];
      for await (const chunk of data) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      await fs.writeFile(filePath, Buffer.concat(chunks));
    }
  }

  async download(key: string): Promise<Buffer> {
    const filePath = this.resolvePath(key);
    return fs.readFile(filePath);
  }

  async getStream(key: string): Promise<Readable> {
    const filePath = this.resolvePath(key);
    // Verify file exists before creating stream
    await fs.access(filePath);
    return createReadStream(filePath);
  }

  async getSignedUrl(key: string, _expiresIn?: number): Promise<string> {
    // Local provider returns the absolute file path
    return this.resolvePath(key);
  }

  async delete(key: string): Promise<void> {
    const filePath = this.resolvePath(key);
    try {
      await fs.unlink(filePath);
    } catch (error: any) {
      if (error.code !== 'ENOENT') throw error;
    }
  }

  async deletePrefix(prefix: string): Promise<void> {
    const dirPath = this.resolvePath(prefix);
    try {
      const entries = await fs.readdir(dirPath, { withFileTypes: true });
      for (const entry of entries) {
        const entryPath = path.join(dirPath, entry.name);
        if (entry.isDirectory()) {
          await fs.rm(entryPath, { recursive: true, force: true });
        } else {
          await fs.unlink(entryPath);
        }
      }
    } catch (error: any) {
      if (error.code !== 'ENOENT') throw error;
    }
  }

  async exists(key: string): Promise<boolean> {
    const filePath = this.resolvePath(key);
    try {
      await fs.access(filePath);
      return true;
    } catch {
      return false;
    }
  }

  async list(prefix: string): Promise<StorageFileInfo[]> {
    const dirPath = this.resolvePath(prefix);
    const results: StorageFileInfo[] = [];

    try {
      const entries = await fs.readdir(dirPath, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isFile()) continue;
        const filePath = path.join(dirPath, entry.name);
        const stat = await fs.stat(filePath);
        results.push({
          key: path.posix.join(prefix, entry.name),
          size: stat.size,
          lastModified: stat.mtime,
        });
      }
    } catch (error: any) {
      if (error.code !== 'ENOENT') throw error;
    }

    return results;
  }
}
